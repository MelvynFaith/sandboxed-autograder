# Load test on the final build (SRS 11.4, NFR-01a, NFR-01b, FR-13, FR-14)

**Date:** 15 Dec 2026. **Author:** Melvyn Faith.
**Build:** `develop` at `46a5b27` (after the user acceptance test, with several questions per
assignment, three languages and the YAML import of a whole assignment). **Scripts:** `infra/loadtest/`,
unchanged since the preliminary run of 30 Oct 2026.

## Status of this run

The SRS asks for the official run on the campus server (Bagian 11.4, 13.1). It was **not run there**:
the server is the only host, now holds the UAT data, and the load test adds 100 student accounts that can
run code and hundreds of submissions (the README of `infra/loadtest/` says never to run it on a server
with real data). The team decided to treat this run, on the final build with the same scripts, as the
official result and to say so in the SRS (v2.2, Bagian 11.4). The limits are below.

## Setup

| | |
|---|---|
| Machine | WSL2 on Windows, 20 logical CPUs, 3.7 GB of RAM, kernel 6.18; PostgreSQL 18, k6 v2.3.0 and the backend on the same host |
| Backend | `develop` at `46a5b27`, the real Grading Harness and `sandbox-exec` built from the same tree, `WORKERS=4`, started in its own systemd scope with a delegated cgroup |
| Data | a fresh database; `seed.sh` registered 100 students and made course `LOAD` with the assignment every account submits to and 30 flood assignments, five test cases each |
| Program | every account submits the same program, `print(int(input()) * 2)`, which scores 100 |
| Method | before each scenario the backend was restarted and the load-test submissions were reset; then `k6 run`, then `seed.sh report` |

## Results

All seven scenarios ended with exit status 0, so every k6 threshold held, and every submission ended
`COMPLETED`.

| Scenario | Requirement | Average | Median | p95 | Maximum | Backend CPU | `memory.peak` | 30 Oct average |
|---|---|---|---|---|---|---|---|---|
| 5 accounts at once | NFR-01a | 384 ms | 343 ms | 515 ms | 556 ms | 2.6 s | 195 MB | 253 ms |
| 10 accounts | NFR-01a | 439 ms | 474 ms | 676 ms | 680 ms | 3.6 s | 198 MB | 281 ms |
| 30 accounts | NFR-01a | 987 ms | 957 ms | 1.63 s | 1.71 s | 10.1 s | 201 MB | 614 ms |
| 60 accounts | NFR-01b | 1.92 s | 1.88 s | 3.53 s | 3.64 s | 23.0 s | 208 MB | 1.21 s |
| 100 accounts | NFR-01b | 3.86 s | 3.86 s | 7.05 s | 7.34 s | 42.7 s | 220 MB | 2.30 s |

- **NFR-01a** (average at most 10 s with up to 30 simultaneous submissions): 0.99 s at 30. Met.
- **NFR-01b** (100 simultaneous submissions neither crash nor lose data; p95 reported): all 100 completed,
  p95 7.05 s, no error, 220 MB peak in the backend's cgroup. Met; the p95 is a baseline, not a target.
- **FR-14** (`ratelimit.js`): one account sent 200 submissions in a row; 1 was accepted and 199 were refused
  with HTTP 429 and a reason (169 because a submission was still queued, 30 because the 30 seconds had not
  passed). The 10 other accounts that submitted meanwhile were graded in 564 ms on average (limit 10 s). Met.
- **FR-13** (`fairness.js`): one account queued 30 submissions, then 10 other accounts submitted. The
  baseline (10 accounts, no flood) was 438 ms, so the limit was 876 ms; the 10 accounts averaged 674 ms
  (1.54 times), p95 899 ms. Met.

## Compared with 30 Oct

Every scenario is about 1.5 times slower than the preliminary run (100 accounts: 2.30 s to 3.86 s) and the
backend used more CPU (100 accounts: 28 s to 43 s). The memory peak is the same within 10 MB. The likely
cause is the work added since 30 Oct (the compile and language phases, per-question lookups), but this was
not isolated; it is one run on a shared machine. Both runs are far inside the targets.

## What this does not show

1. **A different machine than the campus server** (8 cores, 7.8 GiB). The model of SRS 5.1 takes W as the
   server's core count; the per-core speed was not compared. The figures can differ there.
2. **One run per scenario**, no repetition, so no spread.
3. **One tiny program**; real submissions up to 200 lines or using their time limit take longer (the SRS
   excludes the latter from NFR-01a).
4. **No Nginx and no dashboard** in the path: k6 spoke to the backend directly, including the WebSocket.
5. **Python only.** JavaScript and TypeScript submissions (a compile phase, Node.js start-up) were not part
   of the load.
6. **The measured cost per test case** (about 0.2 s per submission when workers are free) is below the
   150 ms per test case of the SRS 5.1 model, which stays conservative.

Raw k6 summaries are kept outside the repository.
