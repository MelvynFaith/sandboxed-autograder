# Project retrospective

**Project:** Secure Sandboxed Auto-Grading Platform, release `v1.0.0` (15 Dec 2026)
**Period:** 18 Aug - 16 Dec 2026 (the plan was 14 weeks; the release came in week 18)

> Written on 16 Dec 2026 by Melvyn Faith from the repository, GitHub, the weekly notes and the sprint
> reviews. No retrospective meeting is recorded for the last weeks, so this is drawn from the record
> and the action items are proposals for the team to confirm. Counts are GitHub's on 16 Dec.

## What was built, against the goals

| Goal (SRS 1.3) | Result | Evidence |
|---|---|---|
| The grading flow works for students, lecturers and administrators | Built, deployed and accepted by the lecturer at the UAT; seven revisions the lecturer asked for were built afterwards | [`docs/uat/hasil-uat-dosen.md`](uat/hasil-uat-dosen.md), CHANGELOG `[1.0.0]` |
| Safe: a student program cannot leave its box | Six walls (an unprivileged service user with AppArmor, six namespaces with no network, a fresh root, cgroup v2 limits, dropped capabilities, and a seccomp allowlist whose every violation is audited). The sandbox suite passes 87 of 87 on three builds in CI; 66 of 66 plus 2 skipped on the final local re-run; 28 of 28 API attack checks | [`docs/qa/adversarial-report.md`](qa/adversarial-report.md) |
| Fast enough for a class (NFR-01a, NFR-01b) | 30 accounts at once average 0.99 s (target 10 s); 100 accounts all completed, p95 7.05 s. Run on a development machine, not on the campus server | [`docs/qa/load-test-final.md`](qa/load-test-final.md) |
| Ready to use | Live on the campus server over HTTPS; axe-core reported 0 violations on 100 page states (8 Dec); usable at 360, 768 and 1280 px, with the checks after 14 Dec listed as not repeated | [`docs/nfr/nfr-11-report.md`](nfr/nfr-11-report.md) |

Size at the release: 179 merged pull requests, 182 commits on `develop`, 12 migrations with a down file
each, and CI gates that held on every merge (Go 78.7 % against 70 %, harness 98.6 % against 90 %,
dashboard 91.3 % statements against 80 %).

## What went well

- **The riskiest part came first.** The sandbox was built and attacked in sprints 1 and 2, before the
  dashboard was finished. When the lecturer asked for JavaScript and TypeScript in December, the answer
  was a new language entry in the harness and one seccomp fix (`io_uring_setup` returns `ENOSYS`), not a
  redesign.
- **Binding contracts held.** The Harness calls the sandbox, the Go scheduler is the only database
  writer, test case content never enters the sandbox, and the result channel is separate from student
  output. No change in December needed to break one of them.
- **Gates caught real problems.** `npm audit` and `govulncheck` found advisories in November and
  December that were fixed the same day; the coverage gates and the adversarial suite ran on every pull
  request; a flaky dialog test was fixed at its cause instead of being retried.
- **Rehearse before touching the server.** The upgrade from schema 8 to 12 was rehearsed on a copy of the
  database, a dump was taken before each redeploy, and the previous binary and dashboard were kept for a
  rollback. The 15 Dec redeploy needed no rollback.
- **Numbers on the slides and in the reports come from runs**, with the build, the machine and the
  limits written next to them, including the places where a number is worse than before (the final load
  test is about 1.5 times slower than the preliminary one).

## What went badly, with the cause we can name

- **The UAT came late.** SRS 11.5 put it in the QA sprint (27 Oct - 9 Nov). No date was confirmed in that
  window (R6) and it took place in December. The result was a second round of changes after the scope
  lock (seven revisions on 14 Dec) and less time for the closing documents. The weekly notes had
  carried R6 as a risk for several weeks without an escalation.
- **The scope was reopened.** The feature freeze of sprint 3 was followed by the lecturer's requests of
  1 Dec (three languages, several questions per assignment, practice and pre-test, forbidden constructs).
  They were accepted and built in one week (33 pull requests). That was possible because of the contracts
  above, but it also meant the interface was reworked on 8 Dec, one day after the features it displays.
- **Work was concentrated.** Of the 95 pull requests merged after 13 Nov, 93 are by one member. Review
  was also uneven: the branch rule requires a pull request and green CI but no approval count
  (`required_approving_review_count` is 0), and 96 of the 179 merged pull requests carry a review by
  someone other than the author. `CONTRIBUTING.md` says one reviewer; the rule did not enforce it.
- **Weekly notes lapsed.** Weeks 14 to 18 were written on 16 Dec from the record, not during those weeks.
- **Some checks were not repeated.** The browser pass of the UAT revisions on the campus server, the
  NFR-11 keyboard and small-screen checks after 14 Dec, and the load test on the campus server were
  skipped or replaced (see below). Each is written down in the report it belongs to.
- **One unexplained failure.** A JavaScript submission timed out once on the campus server on its first
  run; 280 local runs never did. It has not been reproduced.

## Risks, as they ended

| Risk | Outcome |
|---|---|
| R6 UAT date | Happened late; see above |
| R10 public access | Reached from a phone outside the campus network on 12 Nov over HTTP; HTTPS live since 2 Dec |
| Sandbox escape | Not observed in the adversarial runs; the allowlist was audited (77 forbidden calls, all stopped and reported) and deliberately not narrowed after the syscall census |
| Single node, in-process queue | Accepted by the scope lock; startup reconciliation requeues or fails stale `RUNNING` jobs; the `JobQueue` interface keeps a distributed queue possible |

## Action items (proposals)

1. **Escalate a date-bound external dependency after one missed window**, not after four, and write the
   decision in the sprint review.
2. **Set `required_approving_review_count` to 1** on `develop` and `main`, or change `CONTRIBUTING.md` to
   say what is actually enforced.
3. **Write the weekly note in the week**, with the owners named by themselves, and keep the template.
4. **Repeat the load test on the target server** after any large change, on an isolated database so it
   does not disturb a UAT.
5. **Reproduce the JavaScript timeout** on the campus server (first run after a start, with the cold
   page cache) before the next semester's use; the watchdog and the stale-job sweep bound the damage.

## Handover

What the next maintainer needs is in the repository: `README.md` (what it is, how to run it),
`SECURITY.md`, `CONTRIBUTING.md`, `infra/README.md` (install, upgrade, roll back, back up, restore),
`docs/openapi.yaml`, [`docs/user-manual/`](user-manual/README.md), and the CHANGELOG. Test cases,
seed data and credentials are not in the repository by design; the initial administrator account is
created on the server with `autograder seed-admin` and its credentials are handed over outside the
repository (SRS 13.5).
