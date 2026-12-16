# Week 15 progress (24 Nov - 30 Nov 2026)

**Phase / sprint:** After sprint 4: dashboard rework

> Written on 16 Dec 2026 by Melvyn Faith from the repository and GitHub, after the fact. Eight pull
> requests were merged, on 24 and 25 Nov. Dates are GitHub's, in UTC.

## Done

- **Owner: Melvyn Faith. Student side.** Each assignment has a problem page with the statement, a code
  editor and its own submissions ([#150](https://github.com/MelvynFaith/sandboxed-autograder/pull/150)). The report shows the input and the expected output of the
  visible test cases ([#149](https://github.com/MelvynFaith/sandboxed-autograder/pull/149)); hidden test cases still show only status, score, time and memory (FR-03).
  An upload refused by the submission interval now sends `Retry-After` ([#151](https://github.com/MelvynFaith/sandboxed-autograder/pull/151)), and the page shows the
  countdown.
- **Owner: Melvyn Faith. Look and feel.** Light and dark themes are built from semantic colour tokens
  ([#154](https://github.com/MelvynFaith/sandboxed-autograder/pull/154)); Mona Sans and Google Sans Code replace the system fonts, with a theme setting in the profile,
  and the sign-in, profile and history pages were restyled ([#155](https://github.com/MelvynFaith/sandboxed-autograder/pull/155)).
- **Owner: Melvyn Faith. Lecturer side.** An assignment has its own page with tabs for settings, test
  cases and the grade recap ([#156](https://github.com/MelvynFaith/sandboxed-autograder/pull/156)).
- **Owner: Melvyn Faith. Documents.** The NFR-11 report lists the new problem pages ([#152](https://github.com/MelvynFaith/sandboxed-autograder/pull/152)). The SRS and
  the progress report were added as PDF for the course submission ([#153](https://github.com/MelvynFaith/sandboxed-autograder/pull/153)); those PDFs were removed again
  on 15 Dec ([#230](https://github.com/MelvynFaith/sandboxed-autograder/pull/230)).

## In progress / carried over

- **Owner: Melvyn Faith.** The UAT with the lecturer had not taken place (R6).
- **Owner: Melvyn Faith.** The official load test was not run.

## Blockers and risks

- **R6.** No confirmed UAT date.
- **Owner: Melvyn Faith.** No browser pass of the new screens against the real backend is recorded for
  this week; the evidence is the automated tests and CI.

## Next week

- What the record shows for the next week: a browser pass of the new screens against the real backend,
  then the lecturer's requests of 1 Dec: several languages, several questions per assignment, practice
  and pre-test assignments, forbidden constructs in the code.
