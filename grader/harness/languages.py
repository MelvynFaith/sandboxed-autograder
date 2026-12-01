"""The programming languages the Harness can run, and how each one is started and judged.

The names are the ones in the assignment definition (`language`), in scheduler/internal/language
and in the CHECK of migration 000006. A language says three things: the command that runs the
student's file inside sandbox-exec, how to recognise a syntax error and a memory error from what the
program printed, and which line of stderr to show the student.

Interpreters sit under /usr, because sandbox-exec binds only /usr read-only. The environment
sandbox-exec gives the program is empty except for the variables it sets itself (SRS 3.2.1.3).
"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

def _lines(stderr: str) -> list[str]:
    return [line.strip() for line in stderr.strip().splitlines() if line.strip()]


def _last_line(stderr: str) -> str:
    lines = _lines(stderr)
    return lines[-1] if lines else ""


@dataclass(frozen=True)
class Compiler:
    """A compile phase that runs once per submission, before any test case.

    The student's file is copied in as source_name, next to the helper script. The helper prints the
    program to run on stdout and the problems on stderr (see harness/compile.py).
    """

    source_name: str
    # A script shipped with the Harness. It is copied in as helper_name and is not student code.
    helper: Path
    helper_name: str
    argv: tuple[str, ...]


@dataclass(frozen=True)
class Language:
    """How to run and judge one language."""

    name: str
    # The name the file gets inside the sandbox work directory.
    solution_name: str
    # The command, with the solution name as its last item.
    argv: tuple[str, ...]
    # Both look at the whole stderr of a run that exited with a non-zero status.
    is_syntax_error: Callable[[str], bool]
    is_memory_error: Callable[[str], bool]
    # The line shown to the student as the reason for a runtime or syntax error.
    error_line: Callable[[str], str]
    # Set when the student's file must be compiled first. solution_name is the compiler's output.
    compiler: Compiler | None = None


# sandbox-exec man page: -I implies -E, which ignores PYTHONHASHSEED. Use -s -P -B.
PYTHON = Language(
    name="python",
    solution_name="main.py",
    argv=("/usr/bin/python3", "-s", "-P", "-B", "main.py"),
    is_syntax_error=lambda stderr: _last_line(stderr).startswith(
        ("SyntaxError", "IndentationError", "TabError")
    ),
    is_memory_error=lambda stderr: _last_line(stderr).startswith("MemoryError"),
    error_line=_last_line,
)

# Node.js prints the source line and a caret, then "SyntaxError: ..." or "TypeError: ..." and a
# stack, and ends with "Node.js v24.x". The last line is therefore never the reason.
_NODE_ERROR_HEADER = re.compile(r"^(?:Uncaught\s+)?(?:[A-Za-z]*Error|AggregateError)\b")
_NODE_VERSION_LINE = re.compile(r"^Node\.js v\d")
_NODE_HEAP = re.compile(r"JavaScript heap out of memory|Array buffer allocation failed")


def _node_error_line(stderr: str) -> str:
    lines = _lines(stderr)
    for line in lines:
        if _NODE_ERROR_HEADER.match(line):
            return line
    for line in reversed(lines):
        if not _NODE_VERSION_LINE.match(line):
            return line
    return ""


def _node_syntax_error(stderr: str) -> bool:
    return _node_error_line(stderr).startswith("SyntaxError")


JAVASCRIPT = Language(
    name="javascript",
    solution_name="main.js",
    argv=("/usr/local/bin/node", "main.js"),
    is_syntax_error=_node_syntax_error,
    is_memory_error=lambda stderr: _NODE_HEAP.search(stderr) is not None,
    error_line=_node_error_line,
)

# TypeScript is type-checked and compiled once (the compiler is the TypeScript package under
# /usr/local/lib/node_modules, driven by harness/tscompile.js), then every test case runs the
# emitted JavaScript exactly like a JavaScript submission.
TYPESCRIPT = Language(
    name="typescript",
    solution_name=JAVASCRIPT.solution_name,
    argv=JAVASCRIPT.argv,
    is_syntax_error=JAVASCRIPT.is_syntax_error,
    is_memory_error=JAVASCRIPT.is_memory_error,
    error_line=JAVASCRIPT.error_line,
    compiler=Compiler(
        source_name="main.ts",
        helper=Path(__file__).with_name("tscompile.js"),
        helper_name="tscompile.js",
        argv=("/usr/local/bin/node", "tscompile.js"),
    ),
)

LANGUAGES = {language.name: language for language in (PYTHON, JAVASCRIPT, TYPESCRIPT)}
DEFAULT = PYTHON


def get(name: object) -> Language:
    """Return the language called name. Raises ValueError for a name this Harness does not know."""
    if isinstance(name, str) and name in LANGUAGES:
        return LANGUAGES[name]
    raise ValueError(f"language {name!r} is not one of {sorted(LANGUAGES)}")
