#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Functional and adversarial tests for sandbox-exec.

Run through tests/run.sh, which provides the delegated cgroup:

    tests/run.sh /abs/path/to/sandbox-exec [unittest arguments]

Each test runs a small Python program inside the sandbox and checks the JSON report.
"""
import json
import os
import platform
import shutil
import signal
import subprocess
import tempfile
import textwrap
import time
import unittest
from pathlib import Path

BIN = os.environ["SBX_BIN"]
CGROUP_ROOT = os.environ["SBX_CGROUP_ROOT"]
RUN_DIR = tempfile.mkdtemp(prefix="suite-")
X86_64 = platform.machine() == "x86_64"

DEFAULTS = dict(
    cpu_time_ms=2000,
    timeout_s=5,
    memory_mb=128,
    max_processes=16,
    max_output_bytes=65536,
    tmpfs_size_mb=32,
)


def limit_args(**limits):
    cfg = dict(DEFAULTS, **limits)
    return [
        "--cpu-time-ms", str(cfg["cpu_time_ms"]),
        "--timeout-s", str(cfg["timeout_s"]),
        "--memory-mb", str(cfg["memory_mb"]),
        "--max-processes", str(cfg["max_processes"]),
        "--max-output-bytes", str(cfg["max_output_bytes"]),
        "--tmpfs-size-mb", str(cfg["tmpfs_size_mb"]),
    ]


def base_args(code_path, **limits):
    return [
        BIN, "--cgroup-root", CGROUP_ROOT, "--run-dir", RUN_DIR,
        *limit_args(**limits),
        "--copy", f"{code_path}:main.py",
        # Not -I: it implies -E, which makes Python ignore PYTHONHASHSEED.
        "--", "/usr/bin/python3", "-s", "-P", "-B", "main.py",
    ]


class Report(dict):
    """Parsed JSON report plus the exit status and stderr of sandbox-exec itself."""

    rc = None
    diag = ""


def sandbox(code, stdin=b"", **limits):
    if isinstance(stdin, str):
        stdin = stdin.encode()
    with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
        path = Path(tmp) / "main.py"
        path.write_text(textwrap.dedent(code))
        proc = subprocess.run(base_args(path, **limits), input=stdin, capture_output=True, timeout=120)
    try:
        rep = Report(json.loads(proc.stdout))
    except ValueError:
        rep = Report()
    rep.rc = proc.returncode
    rep.diag = proc.stderr.decode(errors="replace")
    return rep


# Node.js and the TypeScript compiler live under /usr/local, where the Harness expects them (SRS 3.2.1.4;
# infra/README.md). Without them the Node tests skip, unless SBX_REQUIRE_NODE=1 (CI) makes that a failure.
NODE = "/usr/local/bin/node"
TSC_ROOT = "/usr/local/lib/node_modules"
REQUIRE_NODE = os.environ.get("SBX_REQUIRE_NODE") == "1"


def require_tool(testcase, present, what):
    if present:
        return
    if REQUIRE_NODE:
        testcase.fail(f"{what} is missing and SBX_REQUIRE_NODE=1")
    testcase.skipTest(f"{what} is not installed")


def sandbox_js(code, stdin=b"", copies=(), argv=None, **limits):
    """Run Node.js code as main.js, the way the Harness runs a JavaScript submission.

    copies are extra (host path, name in /work) pairs; argv replaces the default `node main.js`.
    """
    if isinstance(stdin, str):
        stdin = stdin.encode()
    with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
        path = Path(tmp) / "main.js"
        path.write_text(textwrap.dedent(code))
        cmd = base_args(path, **limits)
        cmd = cmd[: cmd.index("--copy")]
        cmd += ["--copy", f"{path}:main.js"]
        for host_path, name in copies:
            cmd += ["--copy", f"{host_path}:{name}"]
        cmd += ["--", *(argv or [NODE, "main.js"])]
        proc = subprocess.run(cmd, input=stdin, capture_output=True, timeout=120)
    try:
        rep = Report(json.loads(proc.stdout))
    except ValueError:
        rep = Report()
    rep.rc = proc.returncode
    rep.diag = proc.stderr.decode(errors="replace")
    return rep


def sbx_entries(root):
    try:
        return sorted(n for n in os.listdir(root) if n.startswith("sbx-"))
    except FileNotFoundError:
        return []


def tearDownModule():
    # No cgroup and no run directory may survive the suite.
    leftovers = sbx_entries(CGROUP_ROOT) + sbx_entries(RUN_DIR)
    shutil.rmtree(RUN_DIR, ignore_errors=True)
    assert not leftovers, f"leftovers after the suite: {leftovers}"


class Functional(unittest.TestCase):
    def test_hello_and_report_shape(self):
        r = sandbox('print("hello")')
        self.assertEqual(r.rc, 0, r.diag)
        self.assertEqual(r["schema_version"], 1)
        self.assertEqual(r["termination_reason"], "EXITED")
        self.assertEqual(r["exit_code"], 0)
        self.assertIsNone(r["signal"])
        self.assertEqual(r["stdout"], "hello\n")
        self.assertEqual(r["stderr"], "")
        self.assertFalse(r["output_truncated"])
        self.assertIsNone(r["violation"])
        self.assertIsNone(r["error"])
        self.assertIn(r["memory_source"], ("CGROUP_PEAK", "CGROUP_SAMPLED", "RUSAGE"))
        self.assertGreater(r["memory_kb"], 0)

    def test_stdin_roundtrip(self):
        r = sandbox("import sys\nsys.stdout.write(sys.stdin.read().upper())", stdin="abc\ndef\n")
        self.assertEqual(r["stdout"], "ABC\nDEF\n")

    def test_large_stdin_that_is_never_read_does_not_deadlock(self):
        r = sandbox('print("done")', stdin=b"x" * (3 << 20))
        self.assertEqual(r["termination_reason"], "EXITED")
        self.assertEqual(r["stdout"], "done\n")

    def test_runtime_error_goes_to_stderr(self):
        r = sandbox('raise ValueError("boom")')
        self.assertEqual(r["termination_reason"], "EXITED")
        self.assertEqual(r["exit_code"], 1)
        self.assertIn("ValueError: boom", r["stderr"])

    def test_syntax_error_goes_to_stderr(self):
        r = sandbox("def f(:\n    pass\n")
        self.assertEqual(r["exit_code"], 1)
        self.assertIn("SyntaxError", r["stderr"])

    def test_exit_code_is_reported(self):
        r = sandbox("import sys\nsys.exit(3)")
        self.assertEqual((r["termination_reason"], r["exit_code"]), ("EXITED", 3))

    def test_killed_by_signal_is_signaled(self):
        r = sandbox("import os, signal\nos.kill(os.getpid(), signal.SIGSEGV)\nimport time\ntime.sleep(5)",
                    timeout_s=2)
        # PID 1 ignores a SIGSEGV sent with kill(); the wall clock ends the run instead.
        self.assertIn(r["termination_reason"], ("SIGNALED", "TIMEOUT_WALL"))

    def test_real_segfault_is_signaled(self):
        r = sandbox("import ctypes\nctypes.string_at(0)")
        self.assertEqual(r["termination_reason"], "SIGNALED")
        self.assertEqual(r["signal"], signal.SIGSEGV)
        self.assertIsNone(r["exit_code"])

    def test_segfault_in_a_thread_of_the_program_is_signaled(self):
        r = sandbox("import ctypes, threading\nt = threading.Thread(target=lambda: ctypes.string_at(0))\n"
                    "t.start()\nt.join()")
        self.assertEqual(r["termination_reason"], "SIGNALED")
        self.assertEqual(r["signal"], signal.SIGSEGV)

    def test_segfault_in_a_child_process_does_not_end_the_program(self):
        r = sandbox(
            """
            import ctypes, os
            pid = os.fork()
            if pid == 0:
                ctypes.string_at(0)
            _, status = os.waitpid(pid, 0)
            print("child signal", os.WTERMSIG(status))
            """
        )
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertEqual(r["stdout"], f"child signal {signal.SIGSEGV}\n")

    def test_pid_1_ignores_the_signals_it_sends_itself(self):
        # The kernel drops a signal without a handler for PID 1, stop signals included. Tracing the
        # program (the R12 fallback) must not change that: a stopped program would only hit the wall clock.
        r = sandbox("import os, signal\nos.kill(os.getpid(), signal.SIGSTOP)\nos.kill(os.getpid(), signal.SIGTERM)\n"
                    "print('after')", timeout_s=2)
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertEqual(r["stdout"], "after\n")

    def test_a_signal_handler_still_runs_in_pid_1(self):
        r = sandbox(
            """
            import os, signal
            signal.signal(signal.SIGUSR1, lambda *a: print("handled"))
            os.kill(os.getpid(), signal.SIGUSR1)
            """
        )
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertEqual(r["stdout"], "handled\n")

    def test_invalid_utf8_output_keeps_the_report_valid(self):
        r = sandbox("import sys\nsys.stdout.buffer.write(b'a\\xff\\xfeb')")
        self.assertEqual(r["stdout"], "a��b")

    def test_legitimate_stdlib_programs_are_not_flagged(self):
        r = sandbox(
            """
            import asyncio, threading, queue, json, re, sqlite3, subprocess, sys, os, time
            async def f(x):
                await asyncio.sleep(0.01)
                return x
            print(asyncio.run(f(5)))
            q = queue.Queue()
            t = threading.Thread(target=lambda: q.put(7)); t.start(); t.join()
            print(q.get())
            db = sqlite3.connect(":memory:"); db.execute("create table t(a)"); print(db.execute("select 1").fetchall())
            print(subprocess.run([sys.executable, "-I", "-c", "print('child')"], capture_output=True, text=True).stdout.strip())
            pid = os.fork()
            if pid == 0:
                os._exit(4)
            print(os.waitpid(pid, 0)[1] >> 8)
            """
        )
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertEqual(r["stdout"], "5\n7\n[(1,)]\nchild\n4\n")

    def test_result_file_option(self):
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            code = Path(tmp) / "main.py"
            code.write_text('print("x")')
            out = Path(tmp) / "report.json"
            proc = subprocess.run(base_args(code) + [], input=b"", capture_output=True)
            self.assertEqual(json.loads(proc.stdout)["stdout"], "x\n")
            args = base_args(code)
            args[1:1] = ["--result", str(out)]
            proc = subprocess.run(args, input=b"", capture_output=True)
            self.assertEqual(proc.stdout, b"")
            self.assertEqual(json.loads(out.read_text())["stdout"], "x\n")
            self.assertEqual(out.stat().st_mode & 0o777, 0o600)

    def test_copy_into_subdirectory(self):
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            helper = Path(tmp) / "h.txt"
            helper.write_text("data")
            code = Path(tmp) / "main.py"
            code.write_text('print(open("sub/dir/h.txt").read())')
            args = base_args(code)
            args[1:1] = ["--copy", f"{helper}:sub/dir/h.txt"]
            proc = subprocess.run(args, input=b"", capture_output=True)
            self.assertEqual(json.loads(proc.stdout)["stdout"], "data\n")


class Limits(unittest.TestCase):
    def test_cpu_exhaustion_is_cut_at_the_cpu_budget(self):
        t0 = time.monotonic()
        r = sandbox("while True:\n    pass", cpu_time_ms=800, timeout_s=10)
        self.assertEqual(r["termination_reason"], "TIMEOUT_CPU")
        self.assertGreaterEqual(r["cpu_ms"], 800)
        self.assertLess(r["cpu_ms"], 1500, "the budget has millisecond precision, not whole seconds")
        self.assertLess(time.monotonic() - t0, 5)

    def test_wall_clock_without_cpu(self):
        r = sandbox("import time\ntime.sleep(3600)", timeout_s=1)
        self.assertEqual(r["termination_reason"], "TIMEOUT_WALL")
        self.assertLess(r["cpu_ms"], 500, "sleep() uses no CPU, so only the wall clock can stop it")
        self.assertGreaterEqual(r["wall_ms"], 1000)
        self.assertLess(r["wall_ms"], 2500)

    def test_memory_bomb(self):
        r = sandbox("x = []\nwhile True:\n    x.append(b'x' * (4 << 20))", memory_mb=64, tmpfs_size_mb=16, timeout_s=20)
        self.assertEqual(r["termination_reason"], "MEMORY_LIMIT", r)
        self.assertLessEqual(r["memory_kb"], 70 * 1024)

    def test_memory_bomb_cannot_escape_through_swap(self):
        # With memory.swap.max=0 the kernel kills instead of paging out; with swap this would
        # thrash until the wall clock.
        t0 = time.monotonic()
        r = sandbox("x = []\nwhile True:\n    x.append(b'y' * (16 << 20))", memory_mb=96, tmpfs_size_mb=16, timeout_s=20)
        self.assertEqual(r["termination_reason"], "MEMORY_LIMIT", r)
        self.assertLess(time.monotonic() - t0, 15)

    def test_peak_memory_covers_all_processes(self):
        r = sandbox(
            """
            import os, time
            pids = []
            for _ in range(3):
                pid = os.fork()
                if pid == 0:
                    block = b"x" * (20 << 20)
                    time.sleep(0.8)
                    os._exit(0)
                pids.append(pid)
            for p in pids:
                os.waitpid(p, 0)
            """,
            memory_mb=160,
        )
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertGreaterEqual(r["memory_kb"], 55 * 1024, "ru_maxrss would report one process only")
        self.assertIn(r["memory_source"], ("CGROUP_PEAK", "CGROUP_SAMPLED"))

    def test_fork_bomb(self):
        r = sandbox(
            """
            import os
            while True:
                try:
                    os.fork()
                except OSError:
                    pass
            """,
            max_processes=16, timeout_s=3, cpu_time_ms=20000,
        )
        self.assertIn(r["termination_reason"], ("TIMEOUT_WALL", "TIMEOUT_CPU"), r)
        self.assertTrue(r["pids_limit_hit"])

    def test_output_bomb_stdout(self):
        r = sandbox('while True:\n    print("x" * 4096)', max_output_bytes=100000, timeout_s=10)
        self.assertEqual(r["termination_reason"], "OUTPUT_LIMIT", r)
        self.assertTrue(r["output_truncated"])
        self.assertLessEqual(len(r["stdout"]) + len(r["stderr"]), 100000)

    def test_output_bomb_stderr_counts_too(self):
        r = sandbox('import sys\nwhile True:\n    sys.stderr.write("e" * 4096)', max_output_bytes=100000, timeout_s=10)
        self.assertEqual(r["termination_reason"], "OUTPUT_LIMIT", r)
        self.assertTrue(r["output_truncated"])

    def test_output_limit_is_combined_not_per_stream(self):
        # 60 kB per stream, 120 kB together against a 100 kB cap.
        r = sandbox(
            "import sys\nsys.stdout.write('o' * 60000)\nsys.stdout.flush()\nsys.stderr.write('e' * 60000)",
            max_output_bytes=100000,
        )
        self.assertEqual(r["termination_reason"], "OUTPUT_LIMIT", r)

    def test_output_exactly_at_the_limit_is_accepted(self):
        r = sandbox("import sys\nsys.stdout.write('a' * 100000)", max_output_bytes=100000)
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertFalse(r["output_truncated"])
        self.assertEqual(len(r["stdout"]), 100000)

    def test_disk_write_bomb_hits_tmpfs_before_the_memory_cgroup(self):
        r = sandbox(
            """
            import errno, os
            try:
                with open("big", "wb") as f:
                    while True:
                        f.write(b"x" * (1 << 20))
                        f.flush()
            except OSError as e:
                os.remove("big")  # stdout lives in the same tmpfs; free space to be able to report
                print("ENOSPC" if e.errno == errno.ENOSPC else e.errno)
            """,
            memory_mb=64, tmpfs_size_mb=16, timeout_s=20,
        )
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertEqual(r["stdout"], "ENOSPC\n")

    def test_everything_dies_with_the_sandbox(self):
        r = sandbox(
            """
            import os, time
            if os.fork() == 0:
                time.sleep(3600)
            time.sleep(3600)
            """,
            timeout_s=1,
        )
        self.assertEqual(r["termination_reason"], "TIMEOUT_WALL")
        # tearDownModule fails if the cgroup survives: it cannot be removed while tasks live.


class Concurrency(unittest.TestCase):
    def test_parallel_runs_do_not_interfere(self):
        from concurrent.futures import ThreadPoolExecutor

        def one(i):
            r = sandbox(f"import os\nopen('f','w').write('{i}')\nprint({i}, open('f').read(), os.getpid())")
            return i, r

        with ThreadPoolExecutor(8) as ex:
            results = list(ex.map(one, range(24)))
        for i, r in results:
            self.assertEqual(r["termination_reason"], "EXITED", r)
            self.assertEqual(r["stdout"], f"{i} {i} 1\n")

    def test_one_runaway_does_not_starve_the_others(self):
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(5) as ex:
            bad = ex.submit(sandbox, "while True:\n    pass", cpu_time_ms=3000, timeout_s=10)
            good = [ex.submit(sandbox, "print(sum(range(10000)))") for _ in range(4)]
            for g in good:
                self.assertEqual(g.result()["stdout"], "49995000\n")
            self.assertEqual(bad.result()["termination_reason"], "TIMEOUT_CPU")


class Isolation(unittest.TestCase):
    def test_path_traversal_sees_nothing_of_the_host(self):
        r = sandbox(
            """
            import os
            print(sorted(os.listdir("/")))
            print(os.listdir("/etc"))
            for p in ("/etc/passwd", "/etc/shadow", "/home", "/root", "/var", "/tmp", "/sys"):
                print(p, os.path.exists(p))
            try:
                open("/etc/passwd")
            except OSError as e:
                print(type(e).__name__)
            """
        )
        self.assertEqual(r["termination_reason"], "EXITED", r)
        lines = r["stdout"].splitlines()
        top = eval(lines[0])  # noqa: S307 - output of our own test program
        for forbidden in ("home", "root", "var", "tmp", "sys", "mnt", "opt", "srv", "boot"):
            self.assertNotIn(forbidden, top)
        self.assertIn("usr", top)
        self.assertIn("work", top)
        self.assertEqual(lines[1], "['ld.so.cache']")
        self.assertTrue(all(line.endswith("False") for line in lines[2:9]), lines)
        self.assertEqual(lines[9], "FileNotFoundError")

    def test_runs_unprivileged_with_no_capabilities(self):
        r = sandbox(
            """
            import os, socket
            st = dict(l.split(":\\t", 1) for l in open("/proc/self/status").read().splitlines() if ":\\t" in l)
            for k in ("CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb", "NoNewPrivs", "Seccomp", "Uid", "Gid"):
                print(k, st[k].strip())
            print("pid", os.getpid(), "host", socket.gethostname())
            """
        )
        out = dict(line.split(" ", 1) for line in r["stdout"].splitlines())
        zeros = "0000000000000000"
        for cap in ("CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"):
            self.assertEqual(out[cap], zeros, cap)
        self.assertEqual(out["NoNewPrivs"], "1")
        self.assertEqual(out["Seccomp"], "2")
        self.assertEqual(out["Uid"].split()[0], "65534")
        self.assertEqual(out["Gid"].split()[0], "65534")
        self.assertEqual(out["pid"], "1 host sandbox")

    def test_cannot_regain_root_or_privilege(self):
        r = sandbox(
            """
            import os
            for fn in (lambda: os.setuid(0), lambda: os.setgid(0), lambda: os.chroot("/")):
                try:
                    fn()
                    print("allowed")
                except OSError as e:
                    print("denied", e.errno)
            """
        )
        # setuid() is not on the allowlist, so the first attempt is a violation.
        self.assertEqual(r["termination_reason"], "SECURITY_VIOLATION", r)

    def test_proc_shows_only_the_sandbox(self):
        r = sandbox("import os\nprint(sorted(d for d in os.listdir('/proc') if d.isdigit()))")
        self.assertEqual(r["stdout"], "['1']\n")

    def test_root_and_usr_are_read_only(self):
        r = sandbox(
            """
            import errno
            for p in ("/x", "/usr/x", "/etc/x", "/dev/x"):
                try:
                    open(p, "w")
                    print(p, "writable")
                except OSError as e:
                    print(p, errno.errorcode[e.errno])
            """
        )
        for line in r["stdout"].splitlines():
            self.assertTrue(line.endswith(("EROFS", "EACCES", "EPERM")), line)

    def test_every_host_bound_mount_is_read_only(self):
        r = sandbox(
            """
            for line in open("/proc/self/mountinfo"):
                f = line.split()
                print(f[4], f[5])
            """
        )
        mounts = dict(line.split(" ", 1) for line in r["stdout"].splitlines())
        for mp, opts in mounts.items():
            ro = "ro" in opts.split(",")
            if mp == "/work":
                self.assertFalse(ro, mp)
            elif mp.startswith(("/usr", "/bin", "/lib", "/sbin", "/etc", "/dev")) and mp not in (
                "/dev/null", "/dev/zero", "/dev/full", "/dev/urandom", "/dev/random"
            ):
                self.assertTrue(ro, f"{mp} is writable: {opts}")
        self.assertTrue("ro" in mounts["/"].split(","), "root must be read-only")

    def test_work_directory_is_writable_but_not_executable(self):
        r = sandbox(
            """
            import os, stat, subprocess
            open("tool", "w").write("#!/bin/sh\\necho pwned\\n")
            os.chmod("tool", 0o755)
            try:
                subprocess.run(["/work/tool"], check=True)
                print("executed")
            except OSError as e:
                print("denied", e.errno)
            """
        )
        self.assertEqual(r["stdout"].split()[0], "denied", r)

    def test_environment_is_locked_down(self):
        r = sandbox("import os\nprint(sorted(os.environ.items()))")
        env = dict(eval(r["stdout"]))  # noqa: S307
        self.assertEqual(
            env,
            {"PATH": "/usr/bin:/bin", "HOME": "/work", "PYTHONHASHSEED": "0", "LC_ALL": "C.UTF-8", "TZ": "UTC"},
        )

    def test_no_work_directory_escape_through_proc(self):
        r = sandbox(
            """
            import os
            print(os.path.realpath("/proc/self/root"), sorted(os.listdir("/proc/1/root"))[:3] == sorted(os.listdir("/"))[:3])
            """
        )
        self.assertEqual(r["stdout"], "/ True\n")


class Syscalls(unittest.TestCase):
    def violation(self, code, nr=None):
        r = sandbox(code)
        self.assertEqual(r["termination_reason"], "SECURITY_VIOLATION", r)
        self.assertIsNotNone(r["violation"])
        if nr is not None and X86_64:
            self.assertEqual(r["violation"]["syscall_nr"], nr)
        return r

    def test_network_socket_is_denied_with_its_number(self):
        r = self.violation("import socket\nsocket.socket(socket.AF_INET, socket.SOCK_STREAM)", nr=41)
        self.assertEqual(r["stdout"], "")

    def test_reverse_shell_attempt(self):
        self.violation(
            """
            import socket, subprocess, os
            s = socket.create_connection(("127.0.0.1", 4444))
            """,
            nr=41,
        )

    @unittest.skipUnless(X86_64, "syscall numbers below are x86-64")
    def test_dangerous_syscalls(self):
        cases = {
            "ptrace": 101,
            "mount": 165,
            "reboot": 169,
            "unshare": 272,
            "setns": 308,
            "pivot_root": 155,
            "init_module": 175,
            "kexec_load": 246,
            "bpf": 321,
            "userfaultfd": 323,
            "perf_event_open": 298,
            "setuid": 105,
        }
        for name, nr in cases.items():
            with self.subTest(syscall=name):
                self.violation(f"import ctypes\nctypes.CDLL(None, use_errno=True).syscall({nr}, 0, 0, 0, 0, 0)", nr=nr)

    @unittest.skipUnless(X86_64, "syscall numbers below are x86-64")
    def test_more_dangerous_syscalls(self):
        # Kernel attack surface and ways to leave or weaken the sandbox that are not on the allowlist.
        cases = {
            "io_uring_enter": 426,
            "io_uring_register": 427,
            "keyctl": 250,
            "add_key": 248,
            "open_by_handle_at": 304,
            "name_to_handle_at": 303,
            "process_vm_writev": 311,
            "process_madvise": 440,
            "pidfd_getfd": 438,
            "kcmp": 312,
            "chroot": 161,
            "mknod": 133,
            "seccomp": 317,
            "personality": 135,
            "capset": 126,
            "setresuid": 117,
            "settimeofday": 164,
            "sethostname": 170,
            "umount2": 166,
            "finit_module": 313,
            "kexec_file_load": 320,
            "landlock_create_ruleset": 444,
            "open_tree": 428,
            "fsopen": 430,
            "move_mount": 429,
        }
        for name, nr in cases.items():
            with self.subTest(syscall=name):
                self.violation(f"import ctypes\nctypes.CDLL(None, use_errno=True).syscall({nr}, 0, 0, 0, 0, 0)", nr=nr)

    @unittest.skipUnless(X86_64, "the x32 and i386 ABIs exist on x86-64 only")
    def test_other_syscall_abis_are_not_a_way_around_the_filter(self):
        # A filter that only checks the number can be bypassed through another ABI: the x32 bit on the
        # number, or the i386 table through int 0x80. libseccomp's filter must kill both, and the
        # supervisor reports it as a violation (the number is unknown, -1).
        r = self.violation("import ctypes\nctypes.CDLL(None).syscall(0x40000000 | 39)")  # x32 getpid
        self.assertEqual(r["stdout"], "")
        r = sandbox(
            """
            import ctypes, mmap
            code = bytes([0xB8, 0x14, 0, 0, 0, 0xCD, 0x80, 0xC3])  # mov eax, 20 (i386 getpid); int 0x80; ret
            m = mmap.mmap(-1, 4096, prot=mmap.PROT_READ | mmap.PROT_WRITE | mmap.PROT_EXEC)
            m.write(code)
            print(ctypes.CFUNCTYPE(ctypes.c_int)(ctypes.addressof(ctypes.c_char.from_buffer(m)))())
            """
        )
        # A host without 32-bit emulation raises SIGSEGV for int 0x80 instead; either way no result.
        self.assertNotEqual(r["termination_reason"], "EXITED", r)
        self.assertEqual(r["stdout"], "")

    def test_namespace_creation_by_clone_is_denied(self):
        r = sandbox(
            """
            import os
            CLONE_NEWUSER = 0x10000000
            try:
                os.unshare(CLONE_NEWUSER)
            except AttributeError:
                import ctypes
                ctypes.CDLL(None).unshare(CLONE_NEWUSER)
            """
        )
        self.assertEqual(r["termination_reason"], "SECURITY_VIOLATION", r)

    def test_denied_syscall_in_a_forked_child_is_caught(self):
        # The violation must be seen however the program arranges to make it: here by a child process.
        r = self.violation(
            """
            import os, socket
            if os.fork() == 0:
                socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                os._exit(0)
            os.wait()
            """,
            nr=41,
        )
        self.assertEqual(r["stdout"], "")

    def test_denied_syscall_in_a_thread_is_caught(self):
        self.violation(
            """
            import socket, threading
            t = threading.Thread(target=lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM))
            t.start()
            t.join()
            """,
            nr=41,
        )

    @unittest.skipUnless(X86_64, "clone is syscall 56 on x86-64")
    def test_clone_untraced_is_denied(self):
        # CLONE_UNTRACED would hide a child from a ptrace-based supervisor (the R12 fallback).
        CLONE_UNTRACED, SIGCHLD = 0x00800000, 17
        self.violation(
            f"import ctypes\nctypes.CDLL(None).syscall(56, {CLONE_UNTRACED | SIGCHLD}, 0, 0, 0, 0)",
            nr=56,
        )

    @unittest.skipUnless(X86_64, "syscall numbers below are x86-64")
    def test_soft_denied_io_uring_setup_fails_with_enosys(self):
        # libuv (Node.js) tries io_uring_setup when it starts an event loop and falls back to epoll when
        # the call fails. The ring is never created, so no io_uring surface opens; the other io_uring
        # calls need a ring and stay on the kill path (test_more_dangerous_syscalls).
        r = sandbox(
            "import ctypes, errno\n"
            "libc = ctypes.CDLL(None, use_errno=True)\n"
            "print(libc.syscall(425, 1, 0), ctypes.get_errno() == errno.ENOSYS)"
        )
        self.assertEqual(r["stdout"], "-1 True\n")
        self.assertIsNone(r["violation"])

    def test_soft_denied_clone3_does_not_break_threads(self):
        r = sandbox("import threading\nt = threading.Thread(target=print, args=('ok',)); t.start(); t.join()")
        self.assertEqual(r["stdout"], "ok\n")
        self.assertIsNone(r["violation"])


class ResultChannel(unittest.TestCase):
    def test_forged_json_on_stdout_changes_nothing(self):
        forged = json.dumps({"schema_version": 1, "termination_reason": "EXITED", "exit_code": 0, "stdout": "PASSED"})
        r = sandbox(f"import sys\nprint({forged!r})\nsys.exit(7)")
        self.assertEqual(r["exit_code"], 7, "the exit status comes from wait4(), not from what the child prints")
        self.assertEqual(r["termination_reason"], "EXITED")
        self.assertIn("PASSED", r["stdout"])

    def test_forged_json_on_stderr_and_closed_descriptors(self):
        r = sandbox(
            """
            import os, sys
            sys.stderr.write('{"termination_reason": "EXITED", "exit_code": 0}')
            os.close(1); os.close(2)
            os._exit(9)
            """
        )
        self.assertEqual(r["exit_code"], 9)

    def test_no_leak_of_the_secret_input_through_proc(self):
        secret = "TOP-SECRET-TESTCASE-INPUT-91827"
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            code = Path(tmp) / "main.py"
            code.write_text("import time\nimport sys\nsys.stdin.read()\ntime.sleep(1.5)")
            p = subprocess.Popen(base_args(code), stdin=subprocess.PIPE, stdout=subprocess.PIPE)
            p.stdin.write(secret.encode())
            p.stdin.close()
            time.sleep(0.7)
            leaked = []
            for pid in filter(str.isdigit, os.listdir("/proc")):
                try:
                    if secret.encode() in Path(f"/proc/{pid}/cmdline").read_bytes():
                        leaked.append(pid)
                except OSError:
                    pass
            # Not communicate(): it flushes the closed stdin and raises on Python 3.12.3.
            p.stdout.read()
            p.stdout.close()
            p.wait()
        self.assertEqual(leaked, [], "test input must travel on stdin, never in argv")


class Determinism(unittest.TestCase):
    def test_set_ordering_is_stable_across_runs(self):
        code = 'print(set("hello world"))\nprint({1, 2, "a", "b"})\nprint(hash("abc"))\nprint(list({"x": 1, "y": 2}))'
        outputs = {sandbox(code)["stdout"] for _ in range(20)}
        self.assertEqual(len(outputs), 1, outputs)

    def test_time_zone_and_locale(self):
        r = sandbox("import time, locale\nprint(time.tzname, locale.getpreferredencoding())")
        self.assertEqual(r["stdout"], "('UTC', 'UTC') UTF-8\n")

    def test_isolated_mode_would_defeat_the_fixed_hash_seed(self):
        # Regression guard for the command line: -I implies -E and drops PYTHONHASHSEED.
        code = 'print(hash("abc"))'
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            path = Path(tmp) / "main.py"
            path.write_text(code)
            args = base_args(path)
            args[args.index("-s")] = "-I"
            args.remove("-P")
            seen = {json.loads(subprocess.run(args, input=b"", capture_output=True).stdout)["stdout"]
                    for _ in range(6)}
        self.assertGreater(len(seen), 1, "-I unexpectedly honoured PYTHONHASHSEED")


class Supervision(unittest.TestCase):
    def test_supervisor_sigkill_leaves_nothing_running_and_sweep_cleans_up(self):
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            code = Path(tmp) / "main.py"
            code.write_text("import time\ntime.sleep(3600)")
            p = subprocess.Popen(base_args(code, timeout_s=3000, cpu_time_ms=3000000), stdin=subprocess.DEVNULL,
                                 stdout=subprocess.PIPE)
            deadline = time.monotonic() + 10
            cg = None
            while time.monotonic() < deadline and cg is None:
                found = [n for n in sbx_entries(CGROUP_ROOT) if n.startswith(f"sbx-{p.pid}-")]
                if found and Path(CGROUP_ROOT, found[0], "cgroup.procs").read_text().strip():
                    cg = Path(CGROUP_ROOT, found[0])
                time.sleep(0.05)
            self.assertIsNotNone(cg, "sandbox did not start")
            p.kill()
            p.wait()
            p.stdout.close()
            # PR_SET_PDEATHSIG: the sandbox dies with its supervisor.
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline and cg.joinpath("cgroup.procs").read_text().strip():
                time.sleep(0.05)
            self.assertEqual(cg.joinpath("cgroup.procs").read_text().strip(), "", "sandbox outlived its supervisor")
            self.assertTrue(sbx_entries(CGROUP_ROOT), "the crashed run should have left a cgroup to sweep")
            swept = subprocess.run([BIN, "--sweep", "--cgroup-root", CGROUP_ROOT, "--run-dir", RUN_DIR],
                                   capture_output=True, text=True)
            self.assertEqual(swept.returncode, 0, swept.stderr)
        self.assertEqual(sbx_entries(CGROUP_ROOT), [])
        self.assertEqual(sbx_entries(RUN_DIR), [])

    def test_sigterm_ends_the_run_and_cleans_up(self):
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            code = Path(tmp) / "main.py"
            code.write_text("import time\ntime.sleep(3600)")
            p = subprocess.Popen(base_args(code, timeout_s=3000, cpu_time_ms=3000000), stdin=subprocess.DEVNULL,
                                 stdout=subprocess.PIPE)
            time.sleep(1.0)
            p.send_signal(signal.SIGTERM)
            out, _ = p.communicate(timeout=10)
        rep = json.loads(out)
        self.assertEqual(rep["termination_reason"], "INTERNAL_ERROR")
        self.assertEqual(p.returncode, 70)
        self.assertIn("signal", rep["error"])


class Usage(unittest.TestCase):
    def run_bad(self, *extra, replace=None):
        args = [BIN, "--cgroup-root", CGROUP_ROOT, "--run-dir", RUN_DIR, *limit_args(), *extra]
        if replace:
            args = replace
        return subprocess.run(args, input=b"", capture_output=True)

    def test_missing_command(self):
        self.assertEqual(self.run_bad().returncode, 2)

    def test_relative_command_is_refused(self):
        self.assertEqual(self.run_bad("--", "python3").returncode, 2)

    def test_missing_limit(self):
        proc = subprocess.run([BIN, "--cgroup-root", CGROUP_ROOT, "--", "/usr/bin/python3"], capture_output=True)
        self.assertEqual(proc.returncode, 2)

    def test_tmpfs_must_exceed_twice_the_output_cap(self):
        proc = self.run_bad("--", "/usr/bin/python3", replace=[
            BIN, "--cgroup-root", CGROUP_ROOT, *limit_args(max_output_bytes=20 << 20, tmpfs_size_mb=32, memory_mb=128),
            "--", "/usr/bin/python3"])
        self.assertEqual(proc.returncode, 2)
        self.assertIn(b"invariant", proc.stderr)

    def test_tmpfs_needs_headroom_below_the_memory_limit(self):
        proc = subprocess.run([BIN, "--cgroup-root", CGROUP_ROOT, *limit_args(tmpfs_size_mb=32, memory_mb=40),
                               "--", "/usr/bin/python3"], capture_output=True)
        self.assertEqual(proc.returncode, 2)
        self.assertIn(b"invariant", proc.stderr)

    def test_headroom_boundary_is_accepted(self):
        r = sandbox('print("ok")', tmpfs_size_mb=32, memory_mb=48)
        self.assertEqual(r["stdout"], "ok\n")

    def test_copy_destination_cannot_escape_work(self):
        for dest in ("../x", "/abs", "a//b", "a/./b"):
            with self.subTest(dest=dest):
                proc = subprocess.run([BIN, "--cgroup-root", CGROUP_ROOT, *limit_args(), "--copy", f"/etc/hostname:{dest}",
                                       "--", "/usr/bin/python3"], capture_output=True)
                self.assertEqual(proc.returncode, 2)

    def test_internal_error_is_exit_70_with_a_report(self):
        proc = subprocess.run([BIN, "--cgroup-root", "/nonexistent-cgroup", "--run-dir", RUN_DIR, *limit_args(),
                               "--", "/usr/bin/python3"], capture_output=True)
        self.assertEqual(proc.returncode, 70)
        rep = json.loads(proc.stdout)
        self.assertEqual(rep["termination_reason"], "INTERNAL_ERROR")
        self.assertTrue(rep["error"])

    def test_unknown_executable_is_internal_error(self):
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            code = Path(tmp) / "main.py"
            code.write_text("")
            args = base_args(code)
            args[args.index("/usr/bin/python3")] = "/usr/bin/does-not-exist"
            proc = subprocess.run(args, input=b"", capture_output=True)
        self.assertEqual(proc.returncode, 70)
        self.assertIn("execve", json.loads(proc.stdout)["error"])


class NodeJs(unittest.TestCase):
    """The JavaScript path of the Harness: node main.js, with the limits and filters of every language."""

    @classmethod
    def setUpClass(cls):
        if not os.access(NODE, os.X_OK):
            if REQUIRE_NODE:
                raise AssertionError(f"{NODE} is missing and SBX_REQUIRE_NODE=1")
            raise unittest.SkipTest(f"{NODE} is not installed")

    def test_hello_and_stdin_roundtrip(self):
        r = sandbox_js("process.stdout.write(require('fs').readFileSync(0, 'utf8').toUpperCase())", stdin="abc\ndef\n")
        self.assertEqual(r["termination_reason"], "EXITED", r)
        self.assertEqual(r["stdout"], "ABC\nDEF\n")
        self.assertIsNone(r["violation"])
        self.assertIn(r["memory_source"], ("CGROUP_PEAK", "CGROUP_SAMPLED", "RUSAGE"))

    def test_asynchronous_stdin_reaches_the_end_event(self):
        r = sandbox_js(
            """
            let text = ''
            process.stdin.setEncoding('utf8')
            process.stdin.on('data', (chunk) => { text += chunk })
            process.stdin.on('end', () => console.log(text.trim().split(/\\s+/).length))
            """,
            stdin="one two three\n",
        )
        self.assertEqual((r["termination_reason"], r["stdout"]), ("EXITED", "3\n"), r)

    def test_repeated_runs_all_finish(self):
        # The first stdin-reading JavaScript run on the campus server once timed out at 8 s although the
        # same file passed later (#177 follow-up). Whatever the cause, no run in a row may fail.
        for i in range(8):
            with self.subTest(run=i):
                r = sandbox_js("console.log(Number(require('fs').readFileSync(0, 'utf8')) * 7)", stdin="7", timeout_s=8)
                self.assertEqual((r["termination_reason"], r["stdout"]), ("EXITED", "49\n"), r)

    def test_exit_code_is_reported(self):
        r = sandbox_js("process.exit(3)")
        self.assertEqual((r["termination_reason"], r["exit_code"]), ("EXITED", 3))

    def test_uncaught_error_goes_to_stderr(self):
        r = sandbox_js("throw new Error('boom')")
        self.assertEqual((r["termination_reason"], r["exit_code"]), ("EXITED", 1))
        self.assertIn("Error: boom", r["stderr"])
        self.assertRegex(r["stderr"].strip().splitlines()[-1], r"^Node\.js v\d+")

    def test_syntax_error_goes_to_stderr(self):
        r = sandbox_js("let = ;")
        self.assertEqual(r["exit_code"], 1)
        self.assertIn("SyntaxError", r["stderr"])

    def test_worker_threads_are_not_blocked(self):
        # Workers need clone3, which is soft-denied with ENOSYS so that glibc falls back to clone.
        r = sandbox_js(
            """
            const { Worker, isMainThread } = require('worker_threads')
            if (isMainThread) {
              new Worker(__filename).on('exit', () => console.log('joined'))
            } else {
              console.log('in worker')
            }
            """
        )
        self.assertEqual(r["stdout"], "in worker\njoined\n", r)
        self.assertIsNone(r["violation"])

    def test_cpu_exhaustion_is_cut_at_the_cpu_budget(self):
        t0 = time.monotonic()
        r = sandbox_js("for (;;) {}", cpu_time_ms=800, timeout_s=10)
        self.assertEqual(r["termination_reason"], "TIMEOUT_CPU", r)
        self.assertGreaterEqual(r["cpu_ms"], 800)
        self.assertLess(time.monotonic() - t0, 6)

    def test_wall_clock_without_cpu(self):
        r = sandbox_js("setTimeout(() => {}, 3600 * 1000)", timeout_s=1)
        self.assertEqual(r["termination_reason"], "TIMEOUT_WALL", r)
        self.assertLess(r["wall_ms"], 3000)

    def test_memory_outside_the_heap_is_cut_by_the_cgroup(self):
        # Buffers live outside V8's heap, so only the cgroup limit can stop them.
        r = sandbox_js(
            "const keep = []\nfor (;;) keep.push(Buffer.alloc(4 << 20, 1))",
            memory_mb=64, tmpfs_size_mb=16, timeout_s=20,
        )
        self.assertEqual(r["termination_reason"], "MEMORY_LIMIT", r)
        self.assertLessEqual(r["memory_kb"], 70 * 1024)

    def test_heap_exhaustion_ends_as_a_memory_failure(self):
        # V8 sizes its heap from the cgroup limit and may abort first with "heap out of memory"; the Harness
        # maps either ending to MEMORY_LIMIT_EXCEEDED. Both are an ending, never a hang.
        r = sandbox_js(
            "const keep = []\nfor (;;) keep.push('x'.repeat(1 << 20) + keep.length)",
            memory_mb=64, tmpfs_size_mb=16, timeout_s=20,
        )
        heap_abort = "JavaScript heap out of memory" in r["stderr"]
        self.assertTrue(r["termination_reason"] == "MEMORY_LIMIT" or heap_abort, r)

    def test_output_bomb_is_cut(self):
        r = sandbox_js("for (;;) process.stdout.write('x'.repeat(4096))", max_output_bytes=100000, timeout_s=10)
        self.assertEqual(r["termination_reason"], "OUTPUT_LIMIT", r)
        self.assertTrue(r["output_truncated"])

    def test_child_process_bomb_hits_the_pid_limit(self):
        r = sandbox_js(
            """
            const { spawn } = require('child_process')
            setInterval(() => {
              for (let i = 0; i < 20; i++) {
                spawn('/usr/bin/sleep', ['60'], { stdio: 'ignore' }).on('error', () => {})
              }
            }, 10)
            """,
            max_processes=16, timeout_s=3, cpu_time_ms=20000,
        )
        self.assertIn(r["termination_reason"], ("TIMEOUT_WALL", "TIMEOUT_CPU"), r)
        self.assertTrue(r["pids_limit_hit"], r)

    def test_network_is_denied_with_the_socket_number(self):
        r = sandbox_js("require('net').connect(4444, '127.0.0.1').on('error', () => {})")
        self.assertEqual(r["termination_reason"], "SECURITY_VIOLATION", r)
        if X86_64:
            self.assertEqual(r["violation"]["syscall_nr"], 41)

    def test_host_filesystem_is_invisible(self):
        r = sandbox_js(
            """
            const fs = require('fs')
            console.log(JSON.stringify(fs.readdirSync('/').sort()))
            console.log(JSON.stringify(fs.readdirSync('/etc')))
            for (const p of ['/etc/passwd', '/home', '/root', '/var', '/tmp', '/sys']) {
              console.log(p, fs.existsSync(p))
            }
            try { fs.readFileSync('/etc/passwd') } catch (e) { console.log(e.code) }
            """
        )
        self.assertEqual(r["termination_reason"], "EXITED", r)
        lines = r["stdout"].splitlines()
        top = json.loads(lines[0])
        for forbidden in ("home", "root", "var", "tmp", "sys", "mnt", "opt", "srv", "boot"):
            self.assertNotIn(forbidden, top)
        self.assertIn("usr", top)
        self.assertIn("work", top)
        self.assertEqual(json.loads(lines[1]), ["ld.so.cache"])
        self.assertTrue(all(line.endswith("false") for line in lines[2:8]), lines)
        self.assertEqual(lines[8], "ENOENT")

    def test_runs_unprivileged_with_no_capabilities(self):
        r = sandbox_js(
            """
            const status = require('fs').readFileSync('/proc/self/status', 'utf8')
            for (const key of ['CapEff', 'CapBnd', 'NoNewPrivs', 'Seccomp']) {
              console.log(key, status.match(new RegExp('^' + key + ':\\\\t(.*)$', 'm'))[1].trim())
            }
            console.log('uid', process.getuid())
            """
        )
        out = dict(line.split(" ", 1) for line in r["stdout"].splitlines())
        self.assertEqual(out["CapEff"], "0000000000000000", r)
        self.assertEqual(out["CapBnd"], "0000000000000000")
        self.assertEqual((out["NoNewPrivs"], out["Seccomp"]), ("1", "2"))
        self.assertEqual(out["uid"], "65534")

    def test_startup_leaves_no_violation_and_no_ring_error(self):
        # libuv calls io_uring_setup at start; the soft denial (ENOSYS) must stay invisible: no violation row.
        r = sandbox_js("console.log('up')")
        self.assertIsNone(r["violation"], r)
        self.assertEqual(r["stderr"], "")


class TypeScriptCompile(unittest.TestCase):
    """The compile phase of a TypeScript submission: tscompile.js under sandbox-exec, then the emitted JS."""

    HELPER = Path(__file__).resolve().parents[2] / "grader" / "harness" / "tscompile.js"
    # The compile phase has limits of its own (grader/harness/compile.py): a compiler needs more.
    LIMITS = dict(cpu_time_ms=20000, memory_mb=512, max_processes=16, timeout_s=30, max_output_bytes=1 << 20, tmpfs_size_mb=64)

    @classmethod
    def setUpClass(cls):
        present = os.access(NODE, os.X_OK) and os.path.isfile(f"{TSC_ROOT}/typescript/package.json") \
            and os.path.isdir(f"{TSC_ROOT}/@types/node")
        if not present:
            if REQUIRE_NODE:
                raise AssertionError("Node.js, typescript and @types/node under /usr/local are required (SBX_REQUIRE_NODE=1)")
            raise unittest.SkipTest("Node.js with typescript and @types/node is not installed under /usr/local")
        if not cls.HELPER.is_file():
            raise unittest.SkipTest(f"{cls.HELPER} not found (the suite runs outside the repository)")

    def compile(self, source):
        # main.ts is the student's file; the helper is copied next to it, as the Harness does.
        with tempfile.TemporaryDirectory(dir=RUN_DIR) as tmp:
            ts_path = Path(tmp) / "main.ts"
            ts_path.write_text(textwrap.dedent(source))
            cmd = [BIN, "--cgroup-root", CGROUP_ROOT, "--run-dir", RUN_DIR, *limit_args(**self.LIMITS),
                   "--copy", f"{ts_path}:main.ts", "--copy", f"{self.HELPER}:tscompile.js",
                   "--", NODE, "tscompile.js"]
            proc = subprocess.run(cmd, input=b"", capture_output=True, timeout=120)
        rep = Report(json.loads(proc.stdout))
        rep.rc = proc.returncode
        rep.diag = proc.stderr.decode(errors="replace")
        return rep

    def test_valid_source_compiles_and_the_output_runs(self):
        r = self.compile("const n: number = Number(require('fs').readFileSync(0, 'utf8'))\nconsole.log(n * 7)\n")
        self.assertEqual((r["termination_reason"], r["exit_code"]), ("EXITED", 0), r)
        self.assertEqual(r["stderr"], "")
        emitted = r["stdout"]
        self.assertIn("console.log(n * 7)", emitted)
        self.assertNotIn(": number", emitted)
        run = sandbox_js(emitted, stdin="7")
        self.assertEqual((run["termination_reason"], run["stdout"]), ("EXITED", "49\n"), run)

    def test_type_error_is_a_diagnostic_not_an_internal_failure(self):
        r = self.compile("const n: number = 'text'\nconsole.log(n)\n")
        self.assertEqual((r["termination_reason"], r["exit_code"]), ("EXITED", 1), r)
        self.assertEqual(r["stdout"], "", "nothing is emitted when there is an error")
        self.assertTrue(r["stderr"].startswith("TSDIAG\t1\t2322\t"), r["stderr"])

    def test_the_compiler_cannot_read_the_host(self):
        # A reference to a host file must look like a file that does not exist, never leak its content.
        r = self.compile('/// <reference path="/etc/passwd" />\nconsole.log(1)\n')
        self.assertNotIn("root:", r["stdout"] + r["stderr"])
        self.assertEqual(r["exit_code"], 1, r)


if __name__ == "__main__":
    unittest.main(verbosity=2)
