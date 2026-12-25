"""Grade one submission: run every test case and build the report (SRS Appendix C)."""

import json
import tempfile
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from harness import languages
from harness.compare import MatchMode
from harness.compile import compile_code
from harness.rules import CONSTRUCTS, CodeRules, check_code
from harness.runner import Limits, SandboxConfig, TestCaseResult, run_test_case
from harness.verdict import InternalError, Verdict

DEFINITION_VERSION = 1

# The most the program output of all test cases together may take in the report, in bytes of JSON.
# The worker refuses a report over 64 MiB (DefaultMaxReportBytes in scheduler/internal/harness) and
# marks the submission FAILED, so a program that prints without end must not get there: one byte of
# output takes up to 6 bytes of JSON, and a question can have any number of test cases.
REPORT_OUTPUT_BYTES = 32 << 20


@dataclass(frozen=True)
class CaseDefinition:
    """One test case of the assignment definition."""

    id: int
    external_id: str
    input: str
    expected_output: str
    weight: int
    match_mode: MatchMode


@dataclass(frozen=True)
class Definition:
    """Everything needed to grade one submission, as written by the worker."""

    submission_id: int
    limits: Limits
    test_cases: tuple[CaseDefinition, ...]
    code_rules: CodeRules = CodeRules()
    language: languages.Language = languages.DEFAULT


def _require_int(data: Mapping[str, Any], key: str, minimum: int, where: str) -> int:
    value = data.get(key)
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise InternalError(f"{where}.{key} must be an integer >= {minimum}")
    return value


def _require_str(data: Mapping[str, Any], key: str, where: str) -> str:
    value = data.get(key)
    if not isinstance(value, str):
        raise InternalError(f"{where}.{key} must be a string")
    return value


def _parse_case(data: Any, index: int) -> CaseDefinition:
    where = f"test_cases[{index}]"
    if not isinstance(data, dict):
        raise InternalError(f"{where} must be an object")
    try:
        mode = MatchMode(data.get("match_mode"))
    except ValueError as exc:
        raise InternalError(f"{where}.match_mode is not a known mode") from exc
    return CaseDefinition(
        id=_require_int(data, "id", 0, where),
        external_id=_require_str(data, "external_id", where),
        input=_require_str(data, "input", where),
        expected_output=_require_str(data, "expected_output", where),
        weight=_require_int(data, "weight", 0, where),
        match_mode=mode,
    )


MAX_RULE_NAMES = 20
MAX_RULE_NAME_LENGTH = 64


def _is_rule_name(value: Any) -> bool:
    return (
        isinstance(value, str) and value.isidentifier() and len(value) <= MAX_RULE_NAME_LENGTH
    )


def _parse_rules(data: Any) -> CodeRules:
    """Read the optional code_rules object. Absent or null means no rules."""
    if data is None:
        return CodeRules()
    if not isinstance(data, dict):
        raise InternalError("definition.code_rules must be an object")
    constructs = data.get("constructs") or []
    names = data.get("names") or []
    if not isinstance(constructs, list) or not all(c in CONSTRUCTS for c in constructs):
        raise InternalError("definition.code_rules.constructs holds an unknown construct")
    if (
        not isinstance(names, list)
        or len(names) > MAX_RULE_NAMES
        or not all(_is_rule_name(n) for n in names)
    ):
        raise InternalError("definition.code_rules.names must be a short list of identifiers")
    return CodeRules(frozenset(constructs), frozenset(names))


def _parse_language(value: Any) -> languages.Language:
    """Read the optional language. Absent or null means python, as before migration 000006."""
    if value is None:
        return languages.DEFAULT
    try:
        return languages.get(value)
    except ValueError as exc:
        raise InternalError(f"definition.language: {exc}") from exc


def parse_definition(data: Any) -> Definition:
    """Validate the decoded definition file and return it. Raises InternalError if invalid."""
    if not isinstance(data, dict):
        raise InternalError("definition must be a JSON object")
    if data.get("schema_version") != DEFINITION_VERSION:
        raise InternalError(f"definition schema_version must be {DEFINITION_VERSION}")
    submission_id = _require_int(data, "submission_id", 0, "definition")
    limits = data.get("resource_limit")
    if not isinstance(limits, dict):
        raise InternalError("definition.resource_limit must be an object")
    raw_cases = data.get("test_cases")
    if not isinstance(raw_cases, list):
        raise InternalError("definition.test_cases must be a list")

    cases = tuple(_parse_case(raw, i) for i, raw in enumerate(raw_cases))
    if len({case.id for case in cases}) != len(cases):
        raise InternalError("definition lists the same test case id twice")
    rules = _parse_rules(data.get("code_rules"))
    language = _parse_language(data.get("language"))
    if rules and language is not languages.PYTHON:
        raise InternalError("definition.code_rules are only supported for python")
    return Definition(submission_id, Limits.from_dict(limits), cases, rules, language)


def load_definition(path: str) -> Definition:
    """Read and validate the definition file the worker passed with --definition."""
    try:
        text = Path(path).read_text(encoding="utf-8")
        data = json.loads(text)
    except (OSError, ValueError) as exc:
        raise InternalError(f"cannot read the definition file: {exc}") from exc
    return parse_definition(data)


def _fit_output(output: str, budget: int) -> str:
    """Return the longest start of output that takes at most budget bytes as a JSON string."""
    # A character takes at most 12 bytes (a surrogate pair), so most output needs no look.
    if len(output) * 12 <= budget or len(json.dumps(output)) - 2 <= budget:
        return output
    low, high = 0, min(len(output), budget)
    while low < high:
        middle = (low + high + 1) // 2
        if len(json.dumps(output[:middle])) - 2 <= budget:
            low = middle
        else:
            high = middle - 1
    return output[:low]


def _result_dict(
    case: CaseDefinition, result: TestCaseResult, output_budget: int
) -> dict[str, Any]:
    # A test case is all or nothing: the full weight when it passes, otherwise zero.
    score = case.weight if result.status is Verdict.PASSED else 0
    # The verdict compared the whole output; only what the report shows is cut.
    output = _fit_output(result.actual_output, output_budget)
    item: dict[str, Any] = {
        "testcase_id": case.id,
        "external_id": case.external_id,
        "status": result.status.value,
        "score": score,
        "actual_output": output,
        "is_truncated": result.is_truncated or len(output) < len(result.actual_output),
        "exec_time_ms": result.exec_time_ms,
        "memory_kb": result.memory_kb,
        "memory_source": result.memory_source,
    }
    if result.error_message is not None:
        item["error_message"] = result.error_message
    if result.status is Verdict.SECURITY_VIOLATION and result.syscall_nr is not None:
        item["violation"] = {"syscall_nr": result.syscall_nr}
    return item


def _check_rules(definition: Definition, code_path: str) -> str | None:
    """Return the message of the rule the code breaks, or None. An unreadable file is internal."""
    if not definition.code_rules:
        return None
    try:
        source = Path(code_path).read_bytes()
    except OSError as exc:
        raise InternalError(f"cannot read the code file: {exc}") from exc
    violation = check_code(source, definition.code_rules)
    return violation.message if violation is not None else None


def _rejected_report(definition: Definition, verdict: Verdict, message: str) -> dict[str, Any]:
    """Report every test case with the same verdict and message, score 0, without running any."""
    results = [
        {
            "testcase_id": case.id,
            "external_id": case.external_id,
            "status": verdict.value,
            "score": 0,
            "actual_output": "",
            "is_truncated": False,
            "exec_time_ms": 0,
            "memory_kb": 0,
            "memory_source": "RUSAGE",
            "error_message": message,
        }
        for case in definition.test_cases
    ]
    return {
        "submission_id": definition.submission_id,
        "total_score": 0,
        "max_score": sum(case.weight for case in definition.test_cases),
        "results": results,
    }


def grade(
    definition: Definition,
    code_path: str,
    config: SandboxConfig,
    progress: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    """Run every test case one after another and return the report.

    Test cases run sequentially so resource measurements do not interfere. An InternalError
    from any test case stops the run: the submission is then not graded at all. If progress
    is given, it is called with 1, 2, ... just before each test case runs (FR-08).

    If the assignment has code rules and the code breaks one, no test case runs: every one is
    reported as RULE_VIOLATION with score 0. A language with a compile phase compiles once first;
    if the code does not compile, every test case is reported as COMPILE_ERROR with score 0.
    """
    violation = _check_rules(definition, code_path)
    if violation is not None:
        return _rejected_report(definition, Verdict.RULE_VIOLATION, violation)

    if definition.language.compiler is None:
        return _run_cases(definition, code_path, config, progress)
    with tempfile.TemporaryDirectory(prefix="harness-") as workdir:
        compiled = compile_code(config, code_path, definition.language, Path(workdir))
        if compiled.program is None:
            return _rejected_report(definition, Verdict.COMPILE_ERROR, compiled.error or "")
        return _run_cases(definition, str(compiled.program), config, progress)


def _run_cases(
    definition: Definition,
    code_path: str,
    config: SandboxConfig,
    progress: Callable[[int], None] | None,
) -> dict[str, Any]:
    results = []
    output_budget = REPORT_OUTPUT_BYTES // max(len(definition.test_cases), 1)
    for number, case in enumerate(definition.test_cases, start=1):
        if progress is not None:
            progress(number)
        outcome = run_test_case(
            config,
            definition.limits,
            code_path,
            case.input,
            case.expected_output,
            case.match_mode,
            definition.language,
        )
        results.append(_result_dict(case, outcome, output_budget))
    return {
        "submission_id": definition.submission_id,
        "total_score": sum(item["score"] for item in results),
        "max_score": sum(case.weight for case in definition.test_cases),
        "results": results,
    }
