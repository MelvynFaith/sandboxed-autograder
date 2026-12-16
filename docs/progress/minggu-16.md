# Week 16 progress (1 Dec - 7 Dec 2026)

**Phase / sprint:** After sprint 4: the lecturer's requests (the scope was reopened after the original
14 weeks; see [the retrospective](../retrospective.md))

> Written on 16 Dec 2026 by Melvyn Faith from the repository and GitHub, after the fact. This was the
> busiest week of the project: 33 pull requests were merged between 1 and 7 Dec. Dates are GitHub's, in
> UTC. The features carry tests and a CHANGELOG entry.

## Done

- **Owner: Melvyn Faith. Languages.** An assignment can ask for JavaScript ([#166](https://github.com/MelvynFaith/sandboxed-autograder/pull/166)) or TypeScript, which is
  type-checked with the real compiler ([#167](https://github.com/MelvynFaith/sandboxed-autograder/pull/167)), as well as Python. Node.js needed `io_uring_setup` to fail
  with `ENOSYS` instead of being stopped by the filter ([#165](https://github.com/MelvynFaith/sandboxed-autograder/pull/165)); the sandbox tests now run Node.js and the
  TypeScript compiler under `sandbox-exec` ([#186](https://github.com/MelvynFaith/sandboxed-autograder/pull/186)). On 4 Dec a question can offer several languages
  ([#177](https://github.com/MelvynFaith/sandboxed-autograder/pull/177)) and an assignment has several questions ([#176](https://github.com/MelvynFaith/sandboxed-autograder/pull/176)).
- **Owner: Melvyn Faith. Lecturer tools.** Forbidden constructs and names in the code of a question
  ([#164](https://github.com/MelvynFaith/sandboxed-autograder/pull/164)); practice and pre-test assignments with optional deadlines ([#175](https://github.com/MelvynFaith/sandboxed-autograder/pull/175)), whose scores stay out of
  the recap ([#179](https://github.com/MelvynFaith/sandboxed-autograder/pull/179)); the recap counts the highest score of a student ([#162](https://github.com/MelvynFaith/sandboxed-autograder/pull/162)); the students of a CSV file
  are enrolled in a Course ([#163](https://github.com/MelvynFaith/sandboxed-autograder/pull/163)); the Markdown preview and a table of test cases ([#159](https://github.com/MelvynFaith/sandboxed-autograder/pull/159)); the YAML file
  of a question carries its languages and code rules ([#182](https://github.com/MelvynFaith/sandboxed-autograder/pull/182)).
- **Owner: Melvyn Faith. Administration.** Accounts are created from a CSV file with one-time passwords
  ([#168](https://github.com/MelvynFaith/sandboxed-autograder/pull/168)); a password policy and a reset by the administrator ([#169](https://github.com/MelvynFaith/sandboxed-autograder/pull/169)); an administrator can disable and
  enable an account ([#173](https://github.com/MelvynFaith/sandboxed-autograder/pull/173)); `autograder reset-password` recovers a lost administrator password ([#174](https://github.com/MelvynFaith/sandboxed-autograder/pull/174));
  the last active administrator cannot be demoted ([#180](https://github.com/MelvynFaith/sandboxed-autograder/pull/180)); course, assignment, test case and regrade
  changes write audit rows ([#172](https://github.com/MelvynFaith/sandboxed-autograder/pull/172)), and a test asserts that administrator actions name the administrator
  ([#189](https://github.com/MelvynFaith/sandboxed-autograder/pull/189)).
- **Owner: Melvyn Faith. Operations.** The HTTPS site of Nginx and the steps to switch to it ([#171](https://github.com/MelvynFaith/sandboxed-autograder/pull/171));
  HTTPS was live on the campus server on 2 Dec. The backend tells systemd when it is ready and keeps a
  watchdog heartbeat ([#187](https://github.com/MelvynFaith/sandboxed-autograder/pull/187)).
- **Owner: Melvyn Faith. Fixes and tests.** The findings of a browser pass on the real backend
  ([#170](https://github.com/MelvynFaith/sandboxed-autograder/pull/170)); an empty test case list is sent as an empty list ([#158](https://github.com/MelvynFaith/sandboxed-autograder/pull/158)); each submission names its question
  ([#188](https://github.com/MelvynFaith/sandboxed-autograder/pull/188)); the flaky focus tests ([#157](https://github.com/MelvynFaith/sandboxed-autograder/pull/157), [#161](https://github.com/MelvynFaith/sandboxed-autograder/pull/161)) and the dialog dismiss handler ([#181](https://github.com/MelvynFaith/sandboxed-autograder/pull/181)); tests for the
  question routes, the Soal tab and the upload rollback ([#183](https://github.com/MelvynFaith/sandboxed-autograder/pull/183), [#184](https://github.com/MelvynFaith/sandboxed-autograder/pull/184), [#185](https://github.com/MelvynFaith/sandboxed-autograder/pull/185)); and the summary of the
  recap with an explanation of stale grades ([#160](https://github.com/MelvynFaith/sandboxed-autograder/pull/160)).

## In progress / carried over

- **Owner: Melvyn Faith.** The campus server ran schema 8 with the 2 Dec build; the new migrations
  (up to schema 12) were not deployed yet.
- **Owner: Melvyn Faith.** UAT, official load test, release and handover documents.

## Blockers and risks

- **Scope.** The requests of 1 Dec reopened a scope that the feature freeze of sprint 3 had closed. They
  were accepted at the lecturer's request; Go as a fourth language was left out. The cost is the shorter time for the closing documents.
- **Owner: Melvyn Faith.** A dialog test failed once in many CI runs ([#181](https://github.com/MelvynFaith/sandboxed-autograder/pull/181)); it was fixed with the
  cause found, not by retrying.

## Next week

- What the record shows for the next week: the interface rework (new shell, student and lecturer screens, administration split by job), then the
  redeploy with the schema upgrade, rehearsed first.
