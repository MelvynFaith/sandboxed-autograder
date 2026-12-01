import pytest

from harness import languages
from harness.compare import MatchMode
from harness.runner import Limits, SandboxConfig, build_command
from harness.verdict import Verdict, classify

CONFIG = SandboxConfig(sandbox_exec="/opt/sandbox-exec", cgroup_root="/sys/fs/cgroup/grader")
LIMITS = Limits(
    cpu_time_ms=2000,
    memory_mb=128,
    max_processes=16,
    timeout_s=5,
    max_output_bytes=1048576,
    tmpfs_size_mb=32,
)

NODE_SYNTAX_ERROR = """\
/work/main.js:3
console.log("a"
        ^^^^^^^

SyntaxError: missing ) after argument list
    at wrapSafe (node:internal/modules/cjs/loader:1500:18)
    at Module._compile (node:internal/modules/cjs/loader:1541:20)

Node.js v24.23.0
"""

NODE_TYPE_ERROR = """\
/work/main.js:1
null.x
     ^

TypeError: Cannot read properties of null (reading 'x')
    at Object.<anonymous> (/work/main.js:1:6)

Node.js v24.23.0
"""

NODE_THROWN_ERROR = """\
node:internal/process/execution:1
/work/main.js:2
throw new Error("boom");
^

Error: boom
    at Object.<anonymous> (/work/main.js:2:7)

Node.js v24.23.0
"""

NODE_HEAP = """\
<--- Last few GCs --->

FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
----- Native stack trace -----
"""


def exited(code, stderr, stdout=""):
    return {
        "termination_reason": "EXITED",
        "exit_code": code,
        "stdout": stdout,
        "stderr": stderr,
        "output_truncated": False,
    }


def test_the_languages_are_the_ones_the_scheduler_knows():
    # scheduler/internal/language/language.go and migration 000006 list the same names.
    assert set(languages.LANGUAGES) == {"python", "javascript", "typescript"}
    assert languages.DEFAULT is languages.PYTHON
    for name, language in languages.LANGUAGES.items():
        assert language.name == name
        assert language.argv[-1] == language.solution_name


def test_get_returns_a_language_or_raises():
    assert languages.get("javascript") is languages.JAVASCRIPT
    assert languages.get("typescript") is languages.TYPESCRIPT
    for bad in ("", "Python", "TypeScript", "go", None, 3, ["python"]):
        with pytest.raises(ValueError):
            languages.get(bad)


def test_the_python_command_is_unchanged():
    command = build_command(CONFIG, LIMITS, "/tmp/solution.py")
    assert command[-5:] == ["/usr/bin/python3", "-s", "-P", "-B", "main.py"]
    assert "/tmp/solution.py:main.py" in command
    assert command == build_command(CONFIG, LIMITS, "/tmp/solution.py", languages.PYTHON)


def test_the_javascript_command_copies_the_file_and_runs_node():
    command = build_command(CONFIG, LIMITS, "/tmp/solution.js", languages.JAVASCRIPT)
    assert command[command.index("--") + 1 :] == ["/usr/local/bin/node", "main.js"]
    assert command[command.index("--copy") + 1] == "/tmp/solution.js:main.js"
    assert "--memory-mb" in command
    assert command[command.index("--memory-mb") + 1] == "128"


def test_node_error_line_is_the_error_and_not_the_version_banner():
    assert languages.JAVASCRIPT.error_line(NODE_SYNTAX_ERROR) == (
        "SyntaxError: missing ) after argument list"
    )
    assert languages.JAVASCRIPT.error_line(NODE_TYPE_ERROR).startswith("TypeError: Cannot read")
    assert languages.JAVASCRIPT.error_line(NODE_THROWN_ERROR) == "Error: boom"


def test_node_error_line_falls_back_to_the_last_line_that_is_not_the_banner():
    stderr = "Uncaught 'text'\n\nNode.js v24.23.0\n"
    assert languages.JAVASCRIPT.error_line(stderr) == "Uncaught 'text'"
    assert languages.JAVASCRIPT.error_line("") == ""
    assert languages.JAVASCRIPT.error_line("Node.js v24.23.0") == ""


def test_python_error_line_is_the_last_line():
    stderr = "Traceback (most recent call last):\n  File ...\nValueError: nope\n"
    assert languages.PYTHON.error_line(stderr) == "ValueError: nope"
    assert languages.PYTHON.error_line("") == ""


@pytest.mark.parametrize(
    ("stderr", "verdict"),
    [
        (NODE_SYNTAX_ERROR, Verdict.SYNTAX_ERROR),
        (NODE_TYPE_ERROR, Verdict.RUNTIME_ERROR),
        (NODE_THROWN_ERROR, Verdict.RUNTIME_ERROR),
        (NODE_HEAP, Verdict.MEMORY_LIMIT_EXCEEDED),
        ("", Verdict.RUNTIME_ERROR),
    ],
)
def test_a_failed_node_run_is_classified_from_its_stderr(stderr, verdict):
    got = classify(exited(1, stderr), "1\n", MatchMode.EXACT, languages.JAVASCRIPT)
    assert got is verdict


def test_python_messages_are_not_read_as_node_messages_and_the_other_way_round():
    python_syntax = "  File main.py, line 1\nSyntaxError: invalid syntax\n"
    assert classify(exited(1, python_syntax), "", MatchMode.EXACT) is Verdict.SYNTAX_ERROR
    assert (
        classify(exited(1, python_syntax), "", MatchMode.EXACT, languages.JAVASCRIPT)
        is Verdict.SYNTAX_ERROR
    )
    # The same node text under the python rules: the last line is the banner, so a runtime error.
    assert classify(exited(1, NODE_SYNTAX_ERROR), "", MatchMode.EXACT) is Verdict.RUNTIME_ERROR


def test_a_passing_node_run_is_compared_like_any_other():
    assert (
        classify(exited(0, "", "6\n"), "6\n", MatchMode.EXACT, languages.JAVASCRIPT)
        is Verdict.PASSED
    )
    assert (
        classify(exited(0, "", "7\n"), "6\n", MatchMode.EXACT, languages.JAVASCRIPT)
        is Verdict.FAILED
    )


def test_a_program_cannot_pass_by_printing_a_syntax_error_banner_on_stdout():
    # Only stderr of a non-zero exit decides; stdout never does.
    got = classify(exited(1, "", "SyntaxError: x\n"), "", MatchMode.EXACT, languages.JAVASCRIPT)
    assert got is Verdict.RUNTIME_ERROR
