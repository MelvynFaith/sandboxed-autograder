# Grading Harness

A Python program that grades one submission. For each test case it calls `sandbox-exec` once,
sends the test input on stdin, compares the actual output with the expected output, and assigns a
verdict. It returns a single JSON report to the calling worker and **never opens a database
connection.**

**Owner:** Robertus Geraldyn Alexandro Gabeler
**Status:** implemented and tested against the real `sandbox-exec`. Requirements: FR-07 (comparison,
status mapping, scoring) and WBS 4.2 (integration with the sandbox).

## Responsibilities

- Read the assignment definition (test cases, resource limits, match modes) from the file path the
  worker passes in.
- Run test cases sequentially. Never run student code outside `sandbox-exec`.
- Run the student's file in the assignment's language: `python` (`/usr/bin/python3`, standard library only)
  `javascript` (`/usr/local/bin/node`, built-in modules only), or `typescript` (type-checked and compiled
  to JavaScript first, then run like `javascript`), chosen by the `language` field of the definition
  (absent means `python`).
- Compare output with `EXACT` or `WHITESPACE_INSENSITIVE` matching.
- Map sandbox outcomes to verdicts: `PASSED`, `FAILED`, `TIMEOUT`, `MEMORY_LIMIT_EXCEEDED`,
  `RUNTIME_ERROR`, `SYNTAX_ERROR`, `SECURITY_VIOLATION`, `RULE_VIOLATION`, `COMPILE_ERROR`.
- Check the code against the assignment's code rules (forbidden constructs and names) before any test
  case runs, by reading its syntax tree with `ast`; the code is never executed for this.
- Compute weighted per-test scores and the total score.

## Layout

| File | Purpose |
|---|---|
| `harness/compare.py` | `MatchMode` and `outputs_match()` |
| `harness/verdict.py` | `Verdict`, `classify()` (sandbox report to verdict), `InternalError` |
| `harness/languages.py` | `Language` table (`python`, `javascript`, `typescript`): command, syntax and memory error detection, error line, compile step |
| `harness/compile.py` | The compile phase: one sandbox run per submission, with its own limits, then the program for every test case |
| `harness/tscompile.js` | The script that type-checks and compiles `main.ts` with the TypeScript package; copied into the sandbox, not student code |
| `harness/rules.py` | `CodeRules`, `check_code()` (forbidden constructs and names, FR-07) |
| `harness/runner.py` | Builds the `sandbox-exec` command and runs one test case |
| `harness/grade.py` | Reads the definition file, runs every test case, builds the report |
| `harness/progress.py` | Progress lines for the dashboard |
| `harness/__main__.py` | Command line entry point |

## Install

From this directory, with Python 3.11 or newer:

    python3 -m venv .venv
    source .venv/bin/activate
    pip install -e ".[dev]"

In production, the interpreter named in the worker's `HARNESS_COMMAND` must have the package
installed (`pip install .`), for example `HARNESS_COMMAND="/opt/grader/.venv/bin/python -m harness"`.

## Run

The worker starts the Harness like this:

    python -m harness --definition PATH --code PATH

- `--definition` is a JSON file with the assignment definition (`schema_version` 1, `submission_id`,
  `resource_limit`, and `test_cases` with `id`, `external_id`, `input`, `expected_output`, `weight`,
  `match_mode`), and optionally `code_rules` (`constructs`, a subset of `for`, `while`, `comprehension`,
  `import`, and `names`, up to 20 Python identifiers). The exact schema is in
  `scheduler/internal/harness/harness.go`.
- `--code` is the student's source file.

The environment of the Harness is exactly what the worker sets. Two variables are required:

| Variable | Meaning |
|---|---|
| `SANDBOX_EXEC` | Absolute path of `sandbox-exec` |
| `SANDBOX_CGROUP_ROOT` | Delegated cgroup passed to `sandbox-exec` as `--cgroup-root` |

On success the Harness writes one JSON document to standard output (SRS Appendix C) and exits 0:
`submission_id`, `total_score`, `max_score`, and one result per test case. `error_message` and
`violation` are present only when there is one. On any failure it writes nothing to standard output,
prints the reason to standard error, and exits 1, so the worker marks the submission `FAILED`.

The Harness also reports progress for the dashboard (FR-08). If `HARNESS_PROGRESS_FD` names an
open descriptor above 2, it writes one line `{"current_test": n}` to it before each test case,
with `n` counting from 1. Progress is for display only: if the variable is missing or invalid, or
a write fails, the Harness stops writing and grades as usual. The descriptor is never passed on
to `sandbox-exec`.

## Verdicts

| `sandbox-exec` outcome | Verdict |
|---|---|
| `EXITED`, exit code 0, output matches | `PASSED` |
| `EXITED`, exit code 0, output differs or is truncated | `FAILED` |
| `EXITED`, exit code not 0, last stderr line starts with `MemoryError` | `MEMORY_LIMIT_EXCEEDED` |
| `EXITED`, exit code not 0, last stderr line starts with `SyntaxError`, `IndentationError` or `TabError` | `SYNTAX_ERROR` |
| `EXITED`, exit code not 0, anything else | `RUNTIME_ERROR` |
| `SIGNALED` | `RUNTIME_ERROR` |
| `TIMEOUT_WALL`, `TIMEOUT_CPU` | `TIMEOUT` |
| `MEMORY_LIMIT` | `MEMORY_LIMIT_EXCEEDED` |
| `OUTPUT_LIMIT` | `FAILED` (`is_truncated` is true) |
| `SECURITY_VIOLATION` | `SECURITY_VIOLATION` (with the denied syscall number) |
| `INTERNAL_ERROR`, unknown reason, or a malformed report | not a verdict: the Harness stops without a report |

If the assignment has code rules and the code breaks one, no test case runs: every test case is reported
`RULE_VIOLATION` with score 0 and `error_message` "Baris N: ..." naming the first violation. The check
reads names, attribute names and imported module names, so it is a teaching rule and not a security
boundary: a call hidden with `getattr`, `eval` or `map` passes unless the lecturer forbids those names too.
Code that does not parse is not a violation; it fails as `SYNTAX_ERROR` when it runs.

A TypeScript submission is compiled once before any test case. The compiler (`tsc`, driven by
`harness/tscompile.js`) runs in `sandbox-exec` with fixed limits of its own (512 MB, 16 processes, 30 s) and
never runs the student's code; the only thing that leaves the sandbox is its stdout, the emitted JavaScript,
which the Harness keeps in a private temporary directory and passes to every test case, and which is deleted
when grading ends. If the code has a type or syntax error, no test case runs: every one is reported
`COMPILE_ERROR` with score 0 and `error_message` "Baris N: TSnnnn: ..." for the first problem (and a count
of the others). A compile that runs out of time or memory is also a `COMPILE_ERROR`; a compiler that is
missing, crashes or is killed by the sandbox is an internal error, so the submission fails as a pipeline
failure and not as the student's mistake. The compiler can only read the TypeScript package, the Node.js
type declarations and the student's file.

A test case scores its full weight when it is `PASSED` and 0 otherwise. A truncated output never
passes, even if its prefix matches the expected output.

The report shows at most 32 MiB of program output (as JSON) for a whole submission, shared equally by its
test cases, because the worker refuses a report over 64 MiB. Longer output is cut in the report and marked
`is_truncated`; the verdict has already compared all of it.

`WHITESPACE_INSENSITIVE` compares the outputs after `str.split()`, which splits on any run of Unicode
whitespace and ignores leading and trailing whitespace. Tokens are never merged: `12` does not match
`1 2`.

## Build and test

Run from this directory, with the virtual environment active:

    ruff check .
    pytest

The unit tests mock `subprocess`, so they need no sandbox. To try the Harness against the real
`sandbox-exec`, build it (`make` in `sandbox/`) and run the command inside a delegated cgroup with
`sandbox/tests/run.sh`, which exports `SBX_BIN` and `SBX_CGROUP_ROOT`. Run this one from the
repository root, not from `grader/`:

    sandbox/tests/run.sh "$PWD/sandbox/sandbox-exec" --exec ./your-script.sh

Inside the script, set `SANDBOX_EXEC="$SBX_BIN"` and `SANDBOX_CGROUP_ROOT="$SBX_CGROUP_ROOT"`, then
call `python -m harness`. See `sandbox/README.md` ("cgroup delegation") for the host requirements.
