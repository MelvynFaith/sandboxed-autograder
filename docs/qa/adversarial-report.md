# Adversarial test report (SRS 11.3, WBS 6.1) and failure injection (NFR-04)

**Date:** 30 Oct 2026 (week 11), with the campus server run of 12 Nov 2026 (week 13) added.
**Author:** Melvyn Faith.
**Build tested:** `develop` at `62908c7` on the development machine; `develop` at `eeaa8eb` on the
campus server. **Development host:** WSL2 Ubuntu 26.04, kernel 6.18.33.2, cgroup v2, 1 GiB of swap
active, PostgreSQL 18, the real Grading Harness and `sandbox-exec`. The campus server run is in its own
section below.

This report maps each of the 22 attack scenarios of SRS 11.3 to the evidence that exists, says what
was run today and what was not, and lists the gaps. A scenario is marked **pass** only when a test
or a run showed the expected result; **partial** when part of it was shown; **not run** otherwise.
Everything up to the section "Run on the campus server" was run on the development machine; that
section covers the API checks, the `/proc` probe and the crash test on the campus server.

## What was run

| Run | Result |
|---|---|
| Sandbox adversarial suite, normal build (`SCMP_ACT_NOTIFY`), `sandbox/tests/run.sh` | 64 of 64 passed in 17 s |
| Sandbox adversarial suite, ptrace fallback build (`SBX_FORCE_TRACE`, SRS risk R12) | 64 of 64 passed in 16 s |
| API-side checks, [`infra/qa/adversarial_api.py`](../../infra/qa/adversarial_api.py), live backend | 28 of 28 passed |
| `/proc` leak probe, [`infra/qa/cmdline_probe.py`](../../infra/qa/cmdline_probe.py), live backend | no test case marker seen in about 6,000 scans per run, three runs; the control process was found each time |
| Failure injection (section below), live backend | the interrupted submission was recovered and graded, nothing left behind |
| UAT scenario driver (10 programs through the REST API), earlier the same day | 10 of 10 automatic scores equal the hand-made ones, no hidden-content leak |
| The API checks, the `/proc` probe and the failure injection again, on the campus server, 12 Nov | 28 of 28 passed; no marker in 353 scans, control found; the interrupted submission was recovered and graded (details in the section below) |

The sandbox suite also runs in CI in three variants (normal, ptrace fallback, ASan/UBSan); the ASan
variant was not run locally today. The suite passed 64 of 64 on the campus server as a system service
in week 09 (week 09 note), on the build from before the submission API.

## Scenarios

| # | SRS 11.3 scenario | Evidence | Result |
|---|---|---|---|
| 1 | Fork bomb | `Limits.test_fork_bomb` | pass |
| 2 | CPU exhaustion | `Limits.test_cpu_exhaustion_is_cut_at_the_cpu_budget`; the UAT infinite-loop program ends as `TIMEOUT` through the whole pipeline | pass |
| 3 | Wall clock without CPU | `Limits.test_wall_clock_without_cpu` | pass |
| 4 | Memory bomb | `Limits.test_memory_bomb`; the UAT memory-bomb program ends as `MEMORY_LIMIT_EXCEEDED` | pass |
| 5 | Memory bomb via swap | `Limits.test_memory_bomb_cannot_escape_through_swap`; the host had swap (1 GiB), so the test is meaningful | pass |
| 6 | Peak memory of several processes | `Limits.test_peak_memory_covers_all_processes` | pass |
| 7 | Path traversal | `Isolation.test_path_traversal_sees_nothing_of_the_host`, `test_root_and_usr_are_read_only`, `test_every_host_bound_mount_is_read_only` | pass |
| 8 | Network exfiltration | `Syscalls.test_network_socket_is_denied_with_its_number`, `test_reverse_shell_attempt`; the UAT network program ends as `SECURITY_VIOLATION` | pass |
| 9 | Dangerous syscalls, logged with the number | `Syscalls.test_dangerous_syscalls`; the smoke test checks the `SANDBOX_VIOLATION` audit rows with syscall 41 | pass |
| 10 | Output bomb | `Limits.test_output_bomb_stdout`, `test_output_limit_is_combined_not_per_stream`, `test_output_exactly_at_the_limit_is_accepted` | pass |
| 11 | Output bomb via stderr | `Limits.test_output_bomb_stderr_counts_too` | pass |
| 12 | Disk-write bomb | `Limits.test_disk_write_bomb_hits_tmpfs_before_the_memory_cgroup`; the `tmpfs` invariant is refused by `Usage.test_tmpfs_must_exceed_twice_the_output_cap` and `test_tmpfs_needs_headroom_below_the_memory_limit`, and by the API at assignment creation (week 10 note) | pass |
| 13 | Submission flood | 200 uploads in a row from one student: all 200 refused with `429` (the account had a submission seconds earlier); another student's upload during the flood was accepted and graded in 0.5 s. The fairness load test with 10 other accounts (`fairness.js`, FR-13) was **not run** | partial |
| 14 | Forged result | `ResultChannel.test_forged_json_on_stdout_changes_nothing`, `test_forged_json_on_stderr_and_closed_descriptors` | pass |
| 15 | Hidden test case leak | A student sees one of the two test cases (the hidden one is not listed at all); the student report has no `actual_output`, `error_message`, `input` or `expected_output` on the hidden result; the UAT driver found 0 leaks over 10 students; the lecturer of the Course does see the hidden case. `expected_output` never enters the sandbox by design (the sandbox gets one command and stdin) | pass |
| 16 | Leak through `/proc/<pid>/cmdline` | A probe running as the backend's own user scanned every readable `/proc/*/cmdline` and `environ` thousands of times while a submission with unique markers in a hidden test case was graded: the markers were never seen, while a control process with a marker in its argv was found. A reader running as root was not tested | pass |
| 17 | IDOR | Another student reading a submission, its report and its code: `404`; regrade and cancel of another's submission: `404`; the lecturer of another Course reading the code or the recap: `404` | pass |
| 18 | Cross-class access | A student of Course B: `404` on the assignment, on its test cases, and on an upload to it | pass |
| 19 | Role escalation | A student promoting themself to `ADMIN`: `403`, role unchanged, and an audit row with the student's `user_id`; a lecturer cannot change roles, a student cannot list users, a lecturer cannot read the audit log; registering with `role: ADMIN` is refused (`400`) | pass |
| 20 | Session after logout | Refresh token after logout: `401`; after a password change both the token from before and the older one: `401` | pass |
| 21 | Result instability | `Determinism.test_set_ordering_is_stable_across_runs` (20 runs), `test_time_zone_and_locale`, `test_isolated_mode_would_defeat_the_fixed_hash_seed` | pass |
| 22 | Leftovers after a crash | `Supervision.test_supervisor_sigkill_leaves_nothing_running_and_sweep_cleans_up`, `test_sigterm_ends_the_run_and_cleans_up`; the whole-backend case is in the next section | pass |

Result: 21 pass, 1 partial (13), 0 not run.

## Failure injection (NFR-04, SRS 11.2, WBS 6.3)

Procedure, on the live local backend: upload a program that sleeps 8 s, wait until the submission is
`RUNNING`, `SIGKILL` the backend and every `sandbox-exec`, start the backend again, and watch the
submission and the leftovers.

- Submission 29: `RUNNING` when killed. The backend was back after 2.5 s. At start-up the sweep ran
  (`swept leftovers of dead sandbox runs`), the submission was requeued (`"reason":"reconcile"`), and
  it was `COMPLETED` with 10 of 10 about 8 s later. No `sbx-*` cgroup directory and no sandbox process
  was left, right after the kill or after the recovery.
- An earlier submission (28), `RUNNING` when a first attempt of the same probe stopped the backend,
  was requeued the same way when the backend was started again, and graded 10 of 10.

What this does not show: each backend start here gets a new delegated cgroup scope, so the old one
disappeared with the old process and the sweep had no cgroups or mounts to remove. The case the sweep
exists for, a restarted unit that keeps its cgroup and finds `sbx-*` directories and `tmpfs` mounts
from the dead run, needs the real unit. The command for the campus server (`Restart=on-failure` brings the unit back
by itself after 2 s) is below, and its result is in the next section. The pattern is written
`[s]andbox-exec` because `pkill -f` matches whole command lines: the `--kill` string contains the
pattern, so a plain `sandbox-exec` also kills the probe that runs it.

```sh
ADMIN_EMAIL=... ADMIN_PASSWORD=... python3 infra/qa/crash_probe.py \
    --kill 'sudo kill -9 "$(systemctl show -p MainPID --value autograder)"; sudo pkill -9 -f "[s]andbox-exec"' \
    --cgroup-glob '/sys/fs/cgroup/system.slice/autograder.service/sbx-*'
sudo journalctl -u autograder --since '5 min ago' --no-pager -o cat | grep -E 'swept|reconcile|graded'
```

[`infra/qa/crash_probe.py`](../../infra/qa/crash_probe.py) does the procedure above through the API
and exits 1 if the submission does not finish or anything is left. Run on the local backend with its
`--start` option, it printed the same result as the manual run (a new submission, `COMPLETED` 10 of
10 about 7 s after the backend answered again, nothing left).

## Run on the campus server (12 Nov 2026)

After the upgrade of the campus server to `develop` at `eeaa8eb` (Ubuntu 24.04, kernel 6.8.0-139, 8
cores, 7.8 GiB, the backend as a systemd service with a delegated cgroup and `Restart=on-failure`,
PostgreSQL on the same host), the three scripts of `infra/qa/` were run against the backend on its
loopback port, on a database without real data (afterwards it held only the administrator). The
post-upgrade smoke test
(`infra/smoke-test.sh`) had passed with 21 checks, directly and through Nginx.

| Script | Result |
|---|---|
| `adversarial_api.py` | 28 of 28 checks passed: the IDOR, cross-class, role escalation, session and hidden-test-case checks (scenarios 15 and 17 to 20) gave the same answers as on the development machine; during the flood of 200 uploads from one account, another student's upload was accepted (`202`) and graded `COMPLETED` after 0.5 s |
| `cmdline_probe.py`, run as the `grader` user the service runs as | 353 full scans of `/proc/*/cmdline` and `environ` while the submission was graded; the control process with a marker in its argv was found, the test case markers were never seen. This is a much shorter sample than the roughly 6,000 scans per run of the development machine; the difference was not examined |
| `crash_probe.py` | see below |

**Failure injection.** The probe uploaded a program that sleeps for 8 s and waited until the submission
(15) was `RUNNING`. It then sent `SIGKILL` to the service's main process and to every `sandbox-exec`.
Right after the kill there were 0 `sbx-*` cgroup directories and 0 sandbox processes. `/healthz`
answered again after 1.5 s. The journal shows `swept leftovers of dead sandbox runs`, then the
submission queued again with `"reason":"reconcile"`, and the submission was `COMPLETED` with 10 of 10
about 8 s after the restart. After the recovery there were 0 `sbx-*` directories and 0 sandbox
processes.

What this does not show: the kill left no `sbx-*` directory behind, so the start-up sweep ran but had
nothing to remove on this run. The recovery of the interrupted submission is shown on the real unit;
the removal of leftover directories and mounts by the sweep is still covered only by the supervisor
tests of scenario 22.

**An earlier attempt.** The first run of the probe used the command with a plain `pkill -f
sandbox-exec`, which also killed the probe and its shell, so it produced no result. The service had
been restarted once by systemd and the submission of that attempt (14) ended `COMPLETED`; that attempt
was not logged, so it is not counted as evidence. The same attempt printed `Failed to send signal
SIGKILL to auxiliary processes: Invalid argument` from `systemctl kill`, so the command now signals
the main process directly, as in the section above.

The test users, Courses and submissions were removed with `infra/qa/clean.sql` afterwards; the
database again held only the administrator.

## Gaps

1. **Fairness under load (scenario 13)** and the NFR-01 load tests need k6 and staging or a quiet
   server; they are Robertus's WBS 6.2.
2. **On the campus server** the sandbox suite was not rerun on 12 Nov (`sandbox/` did not change
   between the build that ran there before, `f1f67d6`, and `eeaa8eb`), the scripts ran against the
   backend directly and not through Nginx, and the sweep of leftover directories did not get any to
   remove (see above).
3. **The ASan/UBSan variant** was not run locally; CI covers it.
4. **Scope of scenario 16**: the reader was the backend's own user. root can read anything on the
   host, which no process-level measure here prevents.
5. **The syscall allowlist** was reviewed on 12 Nov (section "Audit of the syscall allowlist" at the
   end); what stays reachable on purpose, and what could be narrowed, is listed there.

## How to repeat

```sh
sandbox/tests/run.sh /usr/local/bin/sandbox-exec        # the suite, on a host with cgroup v2
ADMIN_EMAIL=... ADMIN_PASSWORD=... python3 infra/qa/adversarial_api.py --base http://127.0.0.1:8080
ADMIN_EMAIL=... ADMIN_PASSWORD=... python3 infra/qa/cmdline_probe.py --base http://127.0.0.1:8080
```

The three scripts create users, Courses and rejected uploads; run them only on a database without
real data, with the administrator of that database. `infra/qa/clean.sql` removes what they made
(`sudo -u postgres psql -d autograder -v ON_ERROR_STOP=1 -qX < infra/qa/clean.sql`; the redirect lets the `postgres` user read the file from a home directory it cannot enter); on the local
database it removed 38 test users with their Courses, submissions and audit rows and left the 11 UAT
users and their submission untouched.

## Change: `io_uring_setup` refused with ENOSYS (1 Dec 2026)

Node.js (libuv 1.52) calls `io_uring_setup` every time it starts an event loop and uses epoll when the call
fails. With the call on the kill path every Node program ended as `SECURITY_VIOLATION` within 20 ms, so
`io_uring_setup` moved to the `ENOSYS` list of `sandbox/src/filter.c`, next to `clone3` and `openat2`. A program
cannot create a ring either way, so the kernel surface stays closed; `io_uring_enter` and `io_uring_register`
need a ring and stay denied. The audit below counted 77 violations on 12 Nov; the call `io_uring_setup` is no
longer one of them, and `io_uring_enter` and `io_uring_register` were added to `test_more_dangerous_syscalls`.
`test_soft_denied_io_uring_setup_fails_with_enosys` checks that the call returns -1 with `ENOSYS` and no violation.

## Audit of the syscall allowlist (12 Nov 2026)

Scope: the allowlist in `sandbox/src/filter.c`, build of `develop` at `eeaa8eb`, x86-64, kernel 6.18 on
WSL2. Method: read the list, then, for 77 system calls that are not on it, run a one-line Python program
in the real sandbox that issues the call and read the report.

- All 77 were reported as `SECURITY_VIOLATION` with the number of the call. They cover io_uring, the
  key-management calls, `open_by_handle_at`, `process_vm_*`, `kcmp`, `chroot`, `mknod`, `seccomp`,
  `personality`, `capset` and the `set*uid` family, the clock and host-name setters, module loading,
  `kexec`, the new mount API, Landlock, `pidfd_getfd`, SysV IPC, the memory-policy calls, inotify and
  fanotify, and the networking calls, besides `ptrace`, `mount`, `unshare`, `bpf` and the others the suite
  already had.
- The other ABIs do not get around the filter. The x32 bit set on a call number, and the i386 table
  through `int 0x80`, are killed by `SIGSYS` and reported as a violation with the number `-1`: libseccomp's
  default action for a foreign ABI is to kill, which is what closes this classic way around a filter that
  only checks the number. Not shown for other architectures.

Added to the suite: `test_more_dangerous_syscalls` (24 of the 77, the ones with the most kernel surface or
the most value for leaving the sandbox) and `test_other_syscall_abis_are_not_a_way_around_the_filter`. Mutation
check: allowing `keyctl` and `io_uring_setup` in a copy of the filter made the first test fail on exactly those
two calls, and setting the filter's action for a foreign ABI to allow made the second one fail. The suite passes
66 of 66 on the normal build and on the ptrace fallback build.

Reachable on purpose (allowlisted), and what it exposes:

- AF_UNIX `socketpair` with `sendmsg`, `recvmsg`, `sendmmsg`, `recvmmsg` and `setsockopt`/`getsockopt` for any
  option: asyncio's self-pipe needs them. This exposes the AF_UNIX code and the socket options; for example
  `SO_ATTACH_FILTER` reaches the kernel's classic BPF validation (a malformed program was refused with `EINVAL`).
- `splice`, `tee`, `sendfile`, `copy_file_range`: `shutil` uses them; they exercise the pipe and page-cache paths.
- `memfd_create` with `execve`/`execveat`: an anonymous file can be executed, which bypasses the `noexec` flag of
  the work directory. A program can already run native code through `ctypes` and executable mappings, so this adds
  little.
- `fcntl` with every command, `prctl` with 8 commands, `ioctl` with 7 requests.
- `uname` and `sysinfo` report the host's kernel release and memory (the probe printed the WSL2 kernel release
  and its page count), which lets a student fingerprint the kernel.

Candidates to narrow, not changed here (each needs to be tried against the UAT programs and the standard-library
features students use): `memfd_create`, `setsockopt`/`getsockopt` limited to `SOL_SOCKET` options other than filter
attachment, and `uname`/`sysinfo`. The calls CPython actually uses for typical programs were measured on 13 Nov: see the
[syscall census](syscall-census.md), which found `memfd_create`, `setsockopt` and `sysinfo` unused by its 31 programs
and `uname` used by `platform` and `os.uname()`.

Not covered: other architectures (the numbers in the tests are x86-64), kernels with different system calls, and
vulnerabilities in the allowed calls themselves.

## Re-run on the final build (15 Dec 2026)

`develop` at `46a5b27`, normal build (`SCMP_ACT_NOTIFY`), `sandbox/tests/run.sh`, on the development machine
(WSL2 Ubuntu 26.04, cgroup v2): **66 tests passed, 0 failed, 2 skipped** in 17 s. The two skipped classes
are `NodeJs` and `TypeScriptCompile`, because Node.js and the TypeScript compiler are not installed on that
machine; CI installs them (Node 24, `SBX_REQUIRE_NODE=1`) and runs both classes, so they count as run there,
not here. The 64 of 64 above was the count of 30 Oct, before the Node.js and TypeScript tests existed.
Not re-run on 15 Dec: the ptrace fallback build, the ASan/UBSan build (both run in CI), the API-side checks,
the `/proc` probe, the failure injection, and anything on the campus server.

