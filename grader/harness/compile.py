"""The compile phase: build the student's source once, before any test case runs.

The compiler runs inside sandbox-exec like everything else, with limits of its own (a compiler
needs more memory and time than a test case). It compiles the student's file and never runs it.
Its output goes through stdout, the only channel out of the sandbox, so the program it returns is
the compiler's stdout. Problems come back on stderr as lines
"TSDIAG<TAB>line<TAB>code<TAB>message".
"""

from dataclasses import dataclass
from pathlib import Path

from harness.languages import Language
from harness.runner import ERROR_MESSAGE_MAX, Limits, SandboxConfig, run_sandbox
from harness.verdict import InternalError

# Fixed, not the assignment's limits. 2 x max_output_bytes < tmpfs_size_mb < memory_mb must hold.
COMPILE_LIMITS = Limits(
    cpu_time_ms=20_000,
    memory_mb=512,
    max_processes=16,
    timeout_s=30,
    max_output_bytes=1_048_576,
    tmpfs_size_mb=64,
)

DIAGNOSTIC_PREFIX = "TSDIAG\t"
MORE_PREFIX = "TSMORE\t"
TOO_BIG = "Kompilasi gagal: kode atau tipe terlalu besar atau terlalu rumit untuk dikompilasi."


@dataclass(frozen=True)
class Compiled:
    """The outcome of the compile phase: the program to run, or why the student's code failed."""

    program: Path | None = None
    error: str | None = None


def _describe(stderr: str) -> str | None:
    """Turn the compiler's diagnostic lines into one message, or None if there is none."""
    first: tuple[str, str, str] | None = None
    more = 0
    for line in stderr.splitlines():
        if line.startswith(DIAGNOSTIC_PREFIX):
            parts = line[len(DIAGNOSTIC_PREFIX) :].split("\t", 2)
            if len(parts) != 3:
                continue
            if first is None:
                first = (parts[0], parts[1], parts[2])
            else:
                more += 1
        elif line.startswith(MORE_PREFIX):
            tail = line[len(MORE_PREFIX) :].strip()
            more += int(tail) if tail.isdigit() else 0
    if first is None:
        return None
    number, code, text = first
    where = f"Baris {number}: " if number.isdigit() and int(number) > 0 else ""
    message = f"{where}TS{code}: {text}"
    if more:
        message += f" (dan {more} kesalahan lain)"
    return message[:ERROR_MESSAGE_MAX]


def compile_code(
    config: SandboxConfig, code_path: str, language: Language, workdir: Path
) -> Compiled:
    """Compile the student's file. The program is written into workdir.

    Returns Compiled(error=...) when the student's code does not compile, or does not compile within
    the limits. Raises InternalError when the compiler itself cannot do its job (it is missing, it
    crashed, or sandbox-exec saw it break a rule): that is the platform's fault, not the student's.
    """
    compiler = language.compiler
    if compiler is None:
        raise InternalError(f"language {language.name} has no compile phase")
    report = run_sandbox(
        config,
        COMPILE_LIMITS,
        [(code_path, compiler.source_name), (str(compiler.helper), compiler.helper_name)],
        compiler.argv,
    )

    reason = report.get("termination_reason")
    if reason == "EXITED":
        exit_code = report.get("exit_code")
        stdout = report.get("stdout")
        stderr = str(report.get("stderr") or "")
        complete = isinstance(stdout, str) and stdout and not report.get("output_truncated")
        if exit_code == 0 and complete:
            program = workdir / language.solution_name
            program.write_text(stdout, encoding="utf-8")
            return Compiled(program=program)
        if exit_code == 1:
            message = _describe(stderr)
            if message is not None:
                return Compiled(error=message)
        raise InternalError(f"the compiler failed (exit {exit_code}): {stderr.strip()[:200]}")
    if reason in ("TIMEOUT_WALL", "TIMEOUT_CPU", "MEMORY_LIMIT", "OUTPUT_LIMIT", "SIGNALED"):
        return Compiled(error=TOO_BIG)
    raise InternalError(f"the compiler run ended with {reason!r}")
