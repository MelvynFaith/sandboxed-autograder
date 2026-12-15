from pathlib import Path

import pytest

from harness import compile as compile_module
from harness import grade as grade_module
from harness import languages
from harness.compile import COMPILE_LIMITS, TOO_BIG, compile_code
from harness.grade import grade, parse_definition
from harness.runner import SandboxConfig, TestCaseResult
from harness.verdict import InternalError, Verdict

CONFIG = SandboxConfig(sandbox_exec="/opt/sandbox-exec", cgroup_root="/sys/fs/cgroup/grader")
TS = languages.TYPESCRIPT
JS_PROGRAM = '"use strict";\nconsole.log(1);\n'


def make_report(**overrides):
    report = {
        "termination_reason": "EXITED",
        "exit_code": 0,
        "stdout": JS_PROGRAM,
        "stderr": "",
        "output_truncated": False,
    }
    report.update(overrides)
    return report


def install_sandbox(monkeypatch, report):
    calls = []

    def fake(config, limits, copies, argv, input_text=""):
        calls.append((config, limits, list(copies), list(argv), input_text))
        return report

    monkeypatch.setattr(compile_module, "run_sandbox", fake)
    return calls


def test_the_compile_limits_keep_the_sandbox_invariant():
    # CLAUDE.md: 2 x max_output_bytes < tmpfs_size_mb < memory_mb.
    limits = COMPILE_LIMITS
    assert 2 * limits.max_output_bytes < limits.tmpfs_size_mb * 1024 * 1024
    assert limits.tmpfs_size_mb < limits.memory_mb


def test_typescript_runs_the_emitted_javascript_like_javascript():
    assert TS.solution_name == "main.js"
    assert TS.argv == languages.JAVASCRIPT.argv
    assert TS.compiler is not None
    assert TS.compiler.source_name == "main.ts"
    assert TS.compiler.helper.name == "tscompile.js"
    assert TS.compiler.helper.is_file()
    assert languages.PYTHON.compiler is None
    assert languages.JAVASCRIPT.compiler is None


def test_a_good_program_is_written_to_the_work_directory(monkeypatch, tmp_path):
    calls = install_sandbox(monkeypatch, make_report())

    compiled = compile_code(CONFIG, "/tmp/student.ts", TS, tmp_path)

    assert compiled.error is None
    assert compiled.program == tmp_path / "main.js"
    assert compiled.program.read_text(encoding="utf-8") == JS_PROGRAM
    (config, limits, copies, argv, _) = calls[0]
    assert limits is COMPILE_LIMITS
    assert copies == [
        ("/tmp/student.ts", "main.ts"),
        (str(TS.compiler.helper), "tscompile.js"),
    ]
    assert argv == ["/usr/local/bin/node", "tscompile.js"]


def test_the_first_problem_is_the_message_and_the_rest_are_counted(monkeypatch, tmp_path):
    stderr = (
        "TSDIAG\t4\t2322\tType 'string' is not assignable to type 'number'.\n"
        "TSDIAG\t9\t2304\tCannot find name 'x'.\n"
        "TSMORE\t3\n"
    )
    install_sandbox(monkeypatch, make_report(exit_code=1, stdout="", stderr=stderr))

    compiled = compile_code(CONFIG, "/tmp/student.ts", TS, tmp_path)

    assert compiled.program is None
    assert compiled.error == (
        "Baris 4: TS2322: Type 'string' is not assignable to type 'number'. (dan 4 kesalahan lain)"
    )
    assert list(tmp_path.iterdir()) == []


def test_a_problem_without_a_line_has_no_line_prefix(monkeypatch, tmp_path):
    stderr = "TSDIAG\t0\t6053\tFile 'main.ts' not found.\n"
    install_sandbox(monkeypatch, make_report(exit_code=1, stdout="", stderr=stderr))

    assert compile_code(CONFIG, "/x.ts", TS, tmp_path).error == "TS6053: File 'main.ts' not found."


def test_a_long_message_is_cut(monkeypatch, tmp_path):
    stderr = "TSDIAG\t1\t2322\t" + "x" * 2000 + "\n"
    install_sandbox(monkeypatch, make_report(exit_code=1, stdout="", stderr=stderr))

    assert len(compile_code(CONFIG, "/x.ts", TS, tmp_path).error) == 500


@pytest.mark.parametrize(
    "reason", ["TIMEOUT_WALL", "TIMEOUT_CPU", "MEMORY_LIMIT", "OUTPUT_LIMIT", "SIGNALED"]
)
def test_a_compiler_that_runs_out_of_limits_is_the_students_problem(
    monkeypatch, tmp_path, reason
):
    install_sandbox(monkeypatch, make_report(termination_reason=reason, exit_code=None))

    assert compile_code(CONFIG, "/x.ts", TS, tmp_path).error == TOO_BIG


@pytest.mark.parametrize(
    "report",
    [
        make_report(termination_reason="SECURITY_VIOLATION", exit_code=None),
        make_report(termination_reason="INTERNAL_ERROR", exit_code=None),
        make_report(termination_reason="SOMETHING_NEW", exit_code=None),
        make_report(exit_code=2, stdout="", stderr="compiler failure: Cannot find module"),
        make_report(exit_code=1, stdout="", stderr="no diagnostic lines here\n"),
        make_report(exit_code=0, stdout=""),
        make_report(exit_code=0, output_truncated=True),
        make_report(exit_code=0, stdout=None),
    ],
)
def test_a_compiler_that_breaks_is_an_internal_error(monkeypatch, tmp_path, report):
    install_sandbox(monkeypatch, report)

    with pytest.raises(InternalError):
        compile_code(CONFIG, "/x.ts", TS, tmp_path)


def test_a_language_without_a_compiler_cannot_be_compiled(tmp_path):
    with pytest.raises(InternalError):
        compile_code(CONFIG, "/x.js", languages.JAVASCRIPT, tmp_path)


DATA = {
    "schema_version": 1,
    "submission_id": 5,
    "language": "typescript",
    "resource_limit": {
        "cpu_time_ms": 2000,
        "memory_mb": 128,
        "max_processes": 16,
        "timeout_s": 5,
        "max_output_bytes": 1048576,
        "tmpfs_size_mb": 32,
    },
    "test_cases": [
        {
            "id": 1,
            "external_id": "tc_01",
            "input": "1\n",
            "expected_output": "1\n",
            "weight": 3,
            "match_mode": "EXACT",
        },
        {
            "id": 2,
            "external_id": "tc_02",
            "input": "2\n",
            "expected_output": "2\n",
            "weight": 2,
            "match_mode": "EXACT",
        },
    ],
}


def passed():
    return TestCaseResult(
        status=Verdict.PASSED,
        actual_output="1\n",
        is_truncated=False,
        exec_time_ms=10,
        memory_kb=9000,
        memory_source="CGROUP_PEAK",
    )


def test_grade_compiles_once_and_runs_every_case_on_the_program(monkeypatch):
    install_sandbox(monkeypatch, make_report())
    runs = []

    def fake(config, limits, code_path, input_text, expected, mode, language=None):
        runs.append((code_path, Path(code_path).read_text(encoding="utf-8"), language))
        return passed()

    monkeypatch.setattr(grade_module, "run_test_case", fake)
    steps = []

    report = grade(parse_definition(DATA), "/tmp/student.ts", CONFIG, steps.append)

    assert [r[1] for r in runs] == [JS_PROGRAM, JS_PROGRAM]
    assert runs[0][0] == runs[1][0] != "/tmp/student.ts"
    assert all(r[2] is TS for r in runs)
    assert steps == [1, 2]
    assert report["total_score"] == 5
    assert not Path(runs[0][0]).exists(), "the compiled program is removed after grading"


def test_grade_reports_a_compile_error_for_every_case_and_runs_none(monkeypatch):
    stderr = "TSDIAG\t2\t2322\tType 'string' is not assignable to type 'number'.\n"
    install_sandbox(monkeypatch, make_report(exit_code=1, stdout="", stderr=stderr))

    def refuse(*args, **kwargs):
        raise AssertionError("no test case may run")

    monkeypatch.setattr(grade_module, "run_test_case", refuse)
    steps = []

    report = grade(parse_definition(DATA), "/tmp/student.ts", CONFIG, steps.append)

    assert steps == []
    assert report["total_score"] == 0
    assert report["max_score"] == 5
    assert [r["status"] for r in report["results"]] == ["COMPILE_ERROR", "COMPILE_ERROR"]
    assert {r["score"] for r in report["results"]} == {0}
    assert report["results"][0]["error_message"].startswith("Baris 2: TS2322:")
    assert report["results"][0]["testcase_id"] == 1


def test_grade_stops_without_a_report_when_the_compiler_breaks(monkeypatch):
    install_sandbox(monkeypatch, make_report(exit_code=2, stdout="", stderr="boom"))

    with pytest.raises(InternalError):
        grade(parse_definition(DATA), "/tmp/student.ts", CONFIG)
