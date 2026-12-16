# Week 14 progress (17 Nov - 23 Nov 2026)

**Phase / sprint:** After sprint 4: fixes from the browser test and hardening (no sprint was planned; see
[the retrospective](../retrospective.md))

> Written on 16 Dec 2026 by Melvyn Faith from the repository and GitHub, after the fact: the weekly
> notes for weeks 14 to 18 were not written during those weeks. Dates are GitHub's, in UTC. The week
> was quiet: three pull requests were merged, all on 22 Nov, and none between 15 and 21 Nov.

## Done

- **Owner: Melvyn Faith.** The six defects of the browser test of 12 Nov
  ([#129](https://github.com/MelvynFaith/sandboxed-autograder/issues/129) to [#134](https://github.com/MelvynFaith/sandboxed-autograder/issues/134)) are closed (all on 21 Nov). Their fixes were in [#139](https://github.com/MelvynFaith/sandboxed-autograder/pull/139) by Erlangga31, merged on 14
  Nov; the default match mode of a new test case is now `WHITESPACE_INSENSITIVE`, so a correct program no
  longer fails because the expected output has no trailing newline ([#147](https://github.com/MelvynFaith/sandboxed-autograder/pull/147)).
- **Owner: Melvyn Faith.** The syscall census (31 typical programs checked against the allowlist, merged
  in [#144](https://github.com/MelvynFaith/sandboxed-autograder/pull/144) on 14 Nov) was run on the campus server and recorded ([#146](https://github.com/MelvynFaith/sandboxed-autograder/pull/146)). It is the evidence behind the
  decision not to narrow the allowlist.
- **Owner: Melvyn Faith.** The retention job that deletes the file of an old submission now also clears
  the program output stored with it ([#148](https://github.com/MelvynFaith/sandboxed-autograder/pull/148)), so test case content cannot outlive the file.

## In progress / carried over

- **Owner: Melvyn Faith.** The UAT with the lecturer, the official load test, the release to `main`
  and the handover documents, as in the week 13 note. None of them had a date.

## Blockers and risks

- **R6, owner: Melvyn Faith.** No date for the UAT with the lecturer is recorded for this week. The
  deployment window of SRS 13 ended on 23 Nov.
- **Owner: project team.** No work by the other two members was merged this week; the week 13 note's
  open items for them (the manual checks of NFR-11, the official load test run) were still open.

## Next week

- What the record shows for the next week: a rework of the student and lecturer screens (the problem
  page with an editor, themes, the lecturer's assignment page with tabs).
