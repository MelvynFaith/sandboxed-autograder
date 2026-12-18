# Week 17 progress (8 Dec - 14 Dec 2026)

**Phase / sprint:** After sprint 4: interface rework, redeploy and the UAT revisions

> Written on 16 Dec 2026 by Melvyn Faith from the repository and GitHub, after the fact. 38 pull requests
> were merged, 26 of them on 8 Dec. Dates are GitHub's, in UTC.

## Done

- **Owner: Melvyn Faith. Interface rework, 8 Dec ([#192](https://github.com/MelvynFaith/sandboxed-autograder/pull/192) to [#215](https://github.com/MelvynFaith/sandboxed-autograder/pull/215)).** A new shell with theme tokens, IBM
  Plex, shared UI primitives, an error boundary and lazy-loaded routes ([#192](https://github.com/MelvynFaith/sandboxed-autograder/pull/192)); the test strip and verdicts
  read in Indonesian from one status map ([#198](https://github.com/MelvynFaith/sandboxed-autograder/pull/198)); problem and editor side by side on wide screens
  ([#199](https://github.com/MelvynFaith/sandboxed-autograder/pull/199)); a student list with what to do now, grades and filters, and each role opens on its own home
  ([#200](https://github.com/MelvynFaith/sandboxed-autograder/pull/200)); the history with filters and a confirmation for every cancellation ([#201](https://github.com/MelvynFaith/sandboxed-autograder/pull/201)); suggested resource
  limits for a new question ([#202](https://github.com/MelvynFaith/sandboxed-autograder/pull/202)); a filtered, searchable recap ([#203](https://github.com/MelvynFaith/sandboxed-autograder/pull/203)); Courses as a list with a detail
  ([#204](https://github.com/MelvynFaith/sandboxed-autograder/pull/204)); one screen per administration job ([#206](https://github.com/MelvynFaith/sandboxed-autograder/pull/206)); sign-in pages with a product sample ([#207](https://github.com/MelvynFaith/sandboxed-autograder/pull/207)); a
  command palette on Ctrl+K ([#208](https://github.com/MelvynFaith/sandboxed-autograder/pull/208)); wide tables as cards on a phone ([#209](https://github.com/MelvynFaith/sandboxed-autograder/pull/209)); a student preview tab for
  the lecturer ([#211](https://github.com/MelvynFaith/sandboxed-autograder/pull/211)); a drawer for editing a question ([#214](https://github.com/MelvynFaith/sandboxed-autograder/pull/214)); and the API change that gives managers
  the test case figures of each question ([#210](https://github.com/MelvynFaith/sandboxed-autograder/pull/210)), the audit log that names its actor ([#195](https://github.com/MelvynFaith/sandboxed-autograder/pull/195)), and drafts
  kept in the browser ([#196](https://github.com/MelvynFaith/sandboxed-autograder/pull/196)).
- **Owner: Melvyn Faith. Defects found on the way.** The crash when the last question of an assignment was
  deleted, deadlines in WIB and the description of a single-question assignment ([#190](https://github.com/MelvynFaith/sandboxed-autograder/pull/190)); the API now
  refuses to delete the last question ([#191](https://github.com/MelvynFaith/sandboxed-autograder/pull/191)) and the screen does not offer it ([#197](https://github.com/MelvynFaith/sandboxed-autograder/pull/197)); `react-router`
  updated for the advisories reported by `npm audit` ([#193](https://github.com/MelvynFaith/sandboxed-autograder/pull/193)); every control has 44 px for a coarse
  pointer ([#218](https://github.com/MelvynFaith/sandboxed-autograder/pull/218)).
- **Owner: Melvyn Faith. Accessibility.** The NFR-11 report was audited again on the new interface and
  five small link targets enlarged ([#212](https://github.com/MelvynFaith/sandboxed-autograder/pull/212), [#213](https://github.com/MelvynFaith/sandboxed-autograder/pull/213)): axe-core on 100 page states (three roles, light and
  dark, 1280 and 390 px) reported 0 violations after the fixes.
- **Owner: Melvyn Faith. Deployment.** The upgrade from schema 8 to 12 was rehearsed on a copy of the
  database and written down ([#220](https://github.com/MelvynFaith/sandboxed-autograder/pull/220)); the smoke test and the load-test seed work with questions ([#219](https://github.com/MelvynFaith/sandboxed-autograder/pull/219)).
  The campus server was redeployed on 9 Dec with the develop head of that day, with a dump first.
- **UAT with the lecturer** (12 Dec, with one of the lecturers of the Informatics programme). Seven revisions were asked for; all seven were
  built on 14 Dec ([#223](https://github.com/MelvynFaith/sandboxed-autograder/pull/223) to [#227](https://github.com/MelvynFaith/sandboxed-autograder/pull/227)): a question can have no language checked, code rules are shown for
  Python only, the label says "library atau fungsi", the student workspace no longer shows the assignment
  description above the questions, the recap explains its columns, the questions of a whole assignment
  are imported and exported as one YAML file (`schema_version: 3`) with a server-provided example, and
  the Soal tab has "Impor soal" next to "Tambah soal". The table is in
  [`docs/uat/hasil-uat-dosen.md`](../uat/hasil-uat-dosen.md).

## In progress / carried over

- **Owner: Melvyn Faith.** The seven revisions were merged but not yet deployed or looked at again in a
  browser on the campus server.
- **Owner: Melvyn Faith.** The final load test, the adversarial re-run, the release and the closing
  documents.

## Blockers and risks

- **Owner: Melvyn Faith.** The revisions of 14 Dec changed forms and a dialog; their NFR-11 checks were not
  re-measured that week. They were measured on 17 Dec (see the week 18 note).
- **R6 closed in practice:** the UAT took place on 12 Dec and was passed. Its three numbers of SRS 11.5 are
  not recorded in the repository as numbers; the seven revisions are the record there.

## Next week

- Final load test and adversarial re-run on the final build; README, release notes and `v1.0.0`;
  redeploy; the closing documents and the presentation.
