# Week 18 progress (15 Dec - 21 Dec 2026)

**Phase / sprint:** Release and handover

> Written on 16 Dec 2026 by Melvyn Faith from the repository, GitHub and the runs described below, while
> the week is still going. Dates are GitHub's, in UTC. To be updated if anything changes before 21 Dec.

## Done

- **Owner: Melvyn Faith. YAML per assignment.** The scheduler exports and imports the questions of a whole
  assignment ([#226](https://github.com/MelvynFaith/sandboxed-autograder/pull/226)) and the Soal tab has the buttons and a dialog with the example file ([#227](https://github.com/MelvynFaith/sandboxed-autograder/pull/227)); the
  per-question YAML moved out of the test case tab.
- **Owner: Melvyn Faith. Final load test** (`docs/qa/load-test-final.md`, [#229](https://github.com/MelvynFaith/sandboxed-autograder/pull/229)): on the final build, on a
  development machine with 4 workers and k6, all seven scenarios pass: 30 accounts at once average 0.99 s,
  100 accounts average 3.86 s with p95 7.05 s and every submission completed, one account's flood of 200
  uploads got 1 accepted and 199 refused with `429`, and the fairness check shows 1.54 times the
  baseline against a limit of 2. It is about 1.5 times slower than the preliminary run of 30 Oct; the cause
  was not isolated. The team decided not to run it on the campus server, which holds the UAT data, and the
  SRS wording says so.
- **Owner: Melvyn Faith. Adversarial re-run:** 66 passed, 0 failed, 2 skipped (the Node.js and TypeScript
  classes, because Node.js is not installed in the test machine; CI runs them).
- **Owner: Melvyn Faith. Redeploy on 15 Dec:** with a dump first (`autograder-20261215T030554Z.dump`),
  the backend and the dashboard rebuilt, the previous binary and dashboard kept for a rollback, schema 12,
  and the smoke test passed with 21 checks. The browser pass of the new screens on the server was
  skipped by the team for now.
- **Owner: Melvyn Faith. Release:** `README` rewritten ([#228](https://github.com/MelvynFaith/sandboxed-autograder/pull/228)); the temporary course PDFs and a departed
  member's name removed from the team entries ([#230](https://github.com/MelvynFaith/sandboxed-autograder/pull/230)); `chore(release): v1.0.0` ([#231](https://github.com/MelvynFaith/sandboxed-autograder/pull/231)); the release
  merge `develop` to `main` ([#232](https://github.com/MelvynFaith/sandboxed-autograder/pull/232), a merge commit, as the branch rules require); the annotated tag
  `v1.0.0` on the merge commit and the GitHub Release with the whole `[1.0.0]` CHANGELOG section. CI on
  `main` is green.
- **Owner: Melvyn Faith. Housekeeping:** issue [#94](https://github.com/MelvynFaith/sandboxed-autograder/issues/94) closed with the final numbers; stale local branches
  and worktrees removed; the SRS is at v2.2 (private).
- **Documents:** this note, the notes of weeks 14 to 17, [the retrospective](../retrospective.md) and
  the user manual ([`docs/user-manual/`](../user-manual/README.md)).

## In progress / carried over

- **Owner: Melvyn Faith.** Seven Dependabot pull requests ([#233](https://github.com/MelvynFaith/sandboxed-autograder/pull/233) to [#239](https://github.com/MelvynFaith/sandboxed-autograder/pull/239)), opened after the release, are
  open. They are version bumps for Go, ruff, pyyaml, pytest, jsdom, jest-dom and a group of npm packages;
  each needs its CI run read before it is merged.
- **Owner: project team.** The browser pass of the UAT revisions on the campus server, the BAST
  signature and the handover of the initial administrator credentials (SRS 13.5) to the lecturer or the
  server manager.
- **Owner: project team.** One JavaScript submission timed out once on the campus server on its first run;
  280 local runs never did. The cause is not known.

## Blockers and risks

- **Owner: Melvyn Faith.** A kernel update is installed on the campus server but not running; it needs a
  reboot, after which the services come back by themselves (tested on 12 Nov).
- **NFR-11, measured on 17 Dec.** The changes of 14-15 Dec were measured on version 1.0.0 on a local stack:
  0 axe-core violations in 60 scans (360, 768, 1280 px, light and dark), no overflow, 44 px targets on a
  coarse pointer, and the keyboard path of the import dialog. Two small findings are open: the resize
  separator of the student workspace is 20 px wide, and one explanation is not tied to its checkboxes with
  `aria-describedby`. The seven UAT revisions were also re-checked in a browser on the same stack
  (`docs/uat/hasil-uat-dosen.md`).

## Next week

- Close the open items above, then the final presentation and the submission of the documents.
