# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-25

Corrections and hardening after an audit of version 1.0.0.

Upgrading: build the backend with Go 1.27.5; migration 000013 runs when it starts. Install `sandbox-exec`, the
grader and the frontend build again. Install the Nginx configuration again as well (`infra/nginx`), or the new
login limit counts every client as one address.

### Added

- Scheduler: after 10 wrong passwords for one address from one client within 15 minutes, `POST /auth/login`
  answers 429 `too_many_login_attempts` with `Retry-After`. Nginx passes the client address in `X-Real-IP`.
- Scheduler: a question whose test cases cannot all run to their timeout within the 15 minutes of a job is
  refused with 400 `grading_time_exceeded` when it is created, changed or imported (at most 119 test cases of
  5 seconds, or 69 of 10). Before, a slow submission to it ended `FAILED` instead of `TIMEOUT`.
- Scheduler: the daily `expire-code` run also deletes expired refresh tokens, which nothing removed before.
- CI: `clang-tidy` runs on the sandbox, every job has a time limit, and a weekly workflow checks the
  dependencies of all components for known vulnerabilities.

### Fixed

- Scheduler: a student could cancel the regrade a lecturer had queued (FR-16, FR-17), which erased the old
  grade and gave the attempt back. It is refused now with 409 `not_cancellable`.
- Scheduler: cancelling a submission sends the `CANCELLED` frame to the WebSocket clients that watch it (FR-08).
- Scheduler: a login that overlapped a password change, a reset or the disabling of the account could leave a
  valid session behind.
- Scheduler: a request with a NUL character or bytes that are not UTF-8 answers 400 instead of 500, and a CSV
  import says that the file must be UTF-8.
- Scheduler: the deadline of a job includes the TypeScript compile phase, so a slow but valid submission is not
  marked `FAILED`.
- Grader: a program that prints without end on many test cases gets its verdicts. The report was too large for
  the worker, which marked the submission `FAILED`.
- Sandbox: output that cannot be read back is an internal error, not empty output that fails the test case.
- Frontend: a server or network error while the session is renewed no longer logs the user out, and several
  open tabs renew it in turn and follow each other's login and logout.
- Frontend: a status answer that arrives late no longer replaces a newer one.

### Security

- Scheduler: Go 1.27.5 is required to build the backend. It fixes six vulnerabilities in the standard library
  that the backend reaches (GO-2026-7037, 7038, 7039, 7049, 7051 and 7052). Rebuild and install the binary.
- Scheduler: pgx 5.13.0 closes three advisories (GHSA-j38q-h3ph-jjpq, GHSA-95fj-3fxw-g62g and
  GHSA-w9rp-vfrh-q8vv). golang-jwt and `golang.org/x/crypto` are updated as well.
- Frontend: `parse5`, a development dependency, is updated to a version without a known vulnerability.

### Changed

- The dependencies of the frontend and the grader are updated, among them React 19.3.1, Vite 8.4 and jsdom 31.
  The grader needs PyYAML 6.0.4 or newer: install it again in its virtual environment.

### Documentation

- NFR-11 report: the form and dialog changes of 14-15 Dec 2026 (#223 to #227) are measured on version 1.0.0 on a
  local stack with the real backend: 0 axe-core violations in 60 scans (10 states, 360, 768 and 1280 px, light
  and dark), no horizontal overflow, controls at 44 px on a coarse pointer, and the keyboard path of the import
  dialog and the recap guide. Two small findings are recorded and not fixed: the resize separator of the student
  workspace is 20 px wide, and the "Aturan kode" explanation is not linked to the language boxes with
  `aria-describedby`.
- UAT report: each of the seven revisions is re-checked in a browser on version 1.0.0 (local stack, not the
  campus server).

- The user manual (`docs/user-manual/README.md`, in Indonesian) is rewritten for the interface of version 1.0.0:
  student, lecturer and administrator flows, with current screenshots. The notes of the old interface are removed.
- The weekly notes of weeks 14 to 18 and the project retrospective (`docs/retrospective.md`) are added. They
  were written on 16 Dec 2026 from the repository record; the retrospective states that the review rule
  requires no approval count and proposes setting it to one.
- The README team table lists the Project Manager role for Efraim Melvyn Rafelino Lahai.

## [1.0.0] - 2026-12-15

First release: the platform as it ran at the user acceptance test with the lecturer, plus the changes made after it.

### Added

- Frontend (lecturer): the grade recap has a "Cara membaca tabel ini" note above the table (the lecturer's
  review after the UAT of 12 Dec 2026). It says that "Submission terakhir" is the newest submission and not
  the best one, that a question column and the total use the highest score, and that the number after the
  slash (for example / 100) is the sum of the weights of the test cases, not a fixed limit, so two questions
  of 100 give a total of / 200. A practice or pre-test assignment shows only the part about the newest
  submission.
- Frontend (lecturer recap): the total of a student who has a graded answer to only some of the questions
  now says "Baru N dari M soal dinilai" under the score. The API adds up only the questions that have a graded
  best submission, so one correct answer out of three questions showed "3 / 3", which reads as a full score.
  The score itself is unchanged.

- Frontend (interface redesign, lecturer): deleting an assignment, a question or a test case now asks with the
  name of what is deleted and what follows from it (an assignment with submissions cannot be deleted; a question
  or test case that was answered is hidden, not removed; a test case change makes existing grades stale). The
  text under "Hapus assignment" no longer says submissions disappear with it, which the server never did.
  Each question links to its own test cases (`?question=`), the test case table previews the input and the
  output and names the matching mode in words ("Persis", "Abaikan spasi"), and a note above the form says
  that a test case change makes existing grades stale until they are regraded in the recap.
- Frontend (interface redesign, lecturer): the grade recap can be narrowed to the students a lecturer looks
  for: filter chips with their counts (all, not submitted, stale grade, late) and a search by name or email,
  applied to the page that was loaded (the page says so when there is another page). The header row and the
  student column stay in view while the table scrolls. "Submission terakhir" shows the score of the newest
  submission instead of the word "Selesai" (the status is spelled out only while it is waiting, running, failed
  or cancelled). Loading shows placeholders, and an empty course says how to enrol students.
- Frontend (interface redesign, student): the assignment list answers "what do I do now?". A block "Perlu
  dikerjakan" lists the open or late assignments that are not yet fully graded, soonest deadline first (up to
  five); each Course below has a new column "Nilai", the best grade of each question added up (with "1 dari 2
  soal" while a question has no grade yet), filter buttons narrow the list to Aktif, Masa terlambat or Ditutup,
  loading shows placeholders instead of "Memuat...", and on a phone a row is two lines. One request per
  assignment now asks for up to 50 submissions instead of one, which is enough for the 30-per-assignment limit.
- Frontend: each role opens on its own home. A lecturer lands on "Kelola Assignment" and an administrator on
  "Administrasi" (Login, `/`, and a page the role may not open all lead there). The staff version of
  `/assignments`, a dead-end list of statements, is replaced by a redirect, and the lecturer menu no longer
  has "Daftar Assignment".
- Frontend (interface redesign, student): the "pita uji", one cell per test case. While a submission runs the
  cells fill one by one (up to 30 tests; beyond that the plain bar stays); in a report each cell carries the
  verdict of its test with a mark of its own (check, cross, clock, warning, shield) and a text for screen readers,
  a hidden test has a dashed edge and nothing else, and the line next to it says how many tests passed. Verdicts
  now read in Indonesian ("Lulus", "Waktu habis", "Pelanggaran keamanan", ...) with the API enum as the tooltip;
  the report page for lecturers uses the same badge. One module (`components/status.js`) now holds the labels
  and colours of statuses and verdicts that were kept in three places.
- Scheduler (FR-12): the audit log answers who. `GET /admin/audit-logs` rows carry `actor_name` and
  `actor_email` next to `user_id` (additive fields), and the list can be narrowed with `event_type` (exact, as
  `ROLE_CHANGED`), `from` (inclusive) and `to` (exclusive), both RFC 3339 instants; an invalid value answers 400
  `invalid_filter`. `GET /admin/users` takes `q` (a case-insensitive part of the name or email, at most 100
  characters, `%` and `_` read literally) and `role` (`STUDENT`, `LECTURER`, `ADMIN`). Without these parameters
  both lists answer as before. The dashboard uses them in the admin and audit screens of the interface redesign.
- `autograder reset-password --email EMAIL`: the way back in when nobody can log in as an administrator. It gives the account a random one-time password, prints it once, makes the owner choose their own at the next login, revokes the account's refresh tokens and writes `PASSWORD_RESET` to the audit log. Nothing is chosen on the command line, so no password reaches the shell history or the process list. `scheduler/README.md` has the command and `infra/README.md` points to it.
- Account disabling (migration 000009, `users.disabled_at`): an administrator can disable an account on the Admin page or with `PUT /admin/users/{id}/disabled`, and enable it again. A disabled account cannot log in (403 `account_disabled`, said only after a right password), cannot renew a session, and every request with a token it already holds answers 401 at once; its refresh tokens are revoked. Nothing is deleted. An administrator cannot disable their own account, and the last active administrator cannot be disabled, even when two administrators try it at the same moment. `USER_DISABLED` and `USER_ENABLED` go to the audit log. Going back to schema 8 stops while an account is disabled.
- Frontend (interface redesign, lecturer): the question table shows, next to each question, how many test
  cases it has and its highest score (and how many are hidden), and says "Belum ada test case" in the
  warning colour when there are none, because such a question cannot be graded. The figures come from
  `GET /assignments/{id}/questions` for managers; without them (an older server) the cell is only the
  link to the test cases.
- Audit log coverage for changes by lecturers and administrators (FR-12): creating a course, adding, removing and importing enrollments, creating, changing and deleting an assignment, changing resource limits, creating, changing, deleting and importing test cases, and regrading a submission or a whole assignment each write a row that names who did it, in the same transaction as the change. A hidden test case's input and expected output never enter the log, and a request that changes nothing writes nothing. Before this only role changes, password resets, user imports, rate limits and sandbox events were logged.
- HTTPS for the Nginx site (`infra/nginx/autograder-tls.conf`): TLS 1.2 and 1.3 on port 443, port 80 redirects and answers certificate renewals, and a loopback listener keeps the smoke test working on the host. `infra/README.md` has the steps, the checks and the way back; the plain HTTP file stays the starting point of a new install.
- Repository scaffolding: README, MIT license, contribution guide, security policy, and component
  directories.
- GitHub Actions CI. Each component's jobs activate once that component contains code.
- Dependabot for the Go modules, the Python and the npm dependencies (`.github/dependabot.yml`): a weekly
  pull request for the minor and patch updates of each ecosystem, one for each major update, and a
  7-day wait before a new version is proposed; `CONTRIBUTING.md` says how to review them.
- Frontend (interface redesign, small screens): below 640 px the grade recap, a student's own submissions,
  the lecturer's assignment, question and test case tables, and the administration's user and audit tables
  are lists of cards instead of tables that scroll sideways and cut off the actions (the markup is the
  same: each cell shows its column name above its value, and the table roles are kept for assistive
  technology; the parts are `components/ui/Table.jsx`). The note that grades are stale after a test case changed is in the warning colour, not the
  error colour. Times and scores are written by one module (`components/format.js`); the two label modules
  and the pages that had their own copy use it.
- Issue templates for bug reports and user stories, and a pull request template.
- Weekly progress and sprint review templates under `docs/`.
- Sandbox Executor (`sandbox/`): `sandbox-exec` runs one command in user, PID, mount, network, UTS
  and IPC namespaces with cgroup v2 limits, a seccomp allowlist that reports the denied syscall
  number, a deterministic environment and a JSON result channel, plus `--sweep` for crash leftovers
  and an adversarial test suite (`make test`, `make asan`). Ships a man page and `make install`.
- Sandbox Executor (`sandbox/`): a `ptrace` fallback for kernels without seccomp user notification (SRS
  risk R12). The filter then uses `SCMP_ACT_TRACE` and the supervisor traces the program; results are
  unchanged. `make trace` runs the whole suite on it. `clone()` with `CLONE_UNTRACED` is now denied.
- Syscall census (`sandbox/tests/syscall_census.py`, `docs/qa/syscall-census.md`): runs a corpus of 31
  typical Python programs under `strace -f` and in the sandbox and compares the calls they use with the
  seccomp allowlist, including the arguments of `clone`, `ioctl`, `prctl` and `socketpair`. The allowlist is
  unchanged. The result of the run on the campus server (Python 3.12.3) is recorded in the same note.
- Frontend (interface redesign, lecturer): a "Pratinjau" tab on an assignment shows the problem page as a
  student sees it, so a lecturer can check what students are told before the window opens. It is the same
  view as the student's page (`ProblemView`), not a copy, and the examples are limited to the visible test
  cases; a hidden one is neither named nor shown. Nothing can be submitted from it.
- Sandbox host setup (`infra/`): an AppArmor profile that lets `sandbox-exec` create user
  namespaces on Ubuntu 24.04, a systemd unit with cgroup delegation, and install and verification
  steps.
- Scheduler foundation (`scheduler/`): Go module, the initial PostgreSQL schema as a golang-migrate
  migration pair with a test that applies, reverses and checks its constraints, and the `JobQueue`
  interface with its in-process implementation, which serves students round-robin (FR-13). The
  scheduler CI job now starts a PostgreSQL service.
- First administrator (`scheduler/`): `autograder seed-admin --name NAME --email EMAIL` creates the
  first `ADMIN` account with the password from `ADMIN_PASSWORD`, and an `ADMIN_SEEDED` audit row; it
  refuses once an administrator exists (FR-19, SRS 13.2).
- Grading progress over WebSocket (`scheduler/`): `/ws/v1/submissions/{id}` streams queued, running
  test n of total and the final status to the dashboard, authenticated by the one-time ticket
  (FR-08). The Harness may report each test case it starts on `HARNESS_PROGRESS_FD`.
- Scheduler authentication and sessions (`scheduler/`): Argon2id registration/login, JWT access
  tokens, hashed and revocable refresh tokens, self-profile and password management, single-use
  WebSocket tickets, and paginated administrator user management (FR-01, FR-15, FR-19).
- Scheduler auth review updates (`scheduler/`): audit administrator role changes and denied
  attempts; bound Argon2id concurrency; serialize refresh rotation/revocation against user
  credential changes; enforce 200-character display names and equalize unknown-email login work.
- Scheduler (API): `GET /assignments/{id}/questions` gives the lecturer of the Course and administrators the
  test case figures of each question: `test_case_count`, `hidden_test_case_count` and `max_score` (the sum of
  the weights; retired test cases are not counted). A student gets none of them, so the number of hidden
  tests is not disclosed (FR-03). The interface uses them to show, next to each question, how many tests it
  has and its highest score.
- Scheduler health check (`scheduler/internal/health`): the `/healthz` handler reports database
  reachability, live workers and queue depth, and answers `503` when the database is down or the
  worker pool is not at full strength (NFR-09).
- Scheduler courses and enrollment (`scheduler/`): add paginated, role-scoped course lists, course
  creation, enrollment management, and course-scoped assignment listing with object-level access
  checks (FR-18, NFR-10).
- Scheduler course ownership review: require an active lecturer owner for every new course, verify
  administrator-selected lecturer emails transactionally, deny demoted owners access, and distinguish
  unknown-user errors from unavailable-course errors.
- Scheduler assignments (`scheduler/`): add role-scoped assignment CRUD, resource-limit validation,
  paginated test cases with hidden-case filtering, external-ID generation, stale-grade marking, and
  submission-aware test-case deletion.
- Assignment creation now requires all six resource-limit values in `resource_limit` and creates
  the assignment and its one-to-one resource limit atomically, as required by SRS 7.1. This changes
  the earlier API contract: clients must send resource limits when creating an assignment; PUT
  resource-limit only updates the existing row.
- Scheduler submissions (`scheduler/`): accept enrolled-student Python uploads up to 256 KiB,
  enforce assignment deadlines and configured FR-14 rate limits transactionally, save and enqueue
  `QUEUED` jobs with 202 Accepted, provide paginated/filterable student history and scoped submission
  details, and reveal hidden test-case data only to administrators and current Course owners.
- Submission history and reports for the dashboard (`scheduler/`): submission and report responses
  carry `assignment_title`, and each result is marked `is_hidden`, so the dashboard can name the
  assignment and mask what a student may not see (FR-09, FR-10).
- Regrade and cancel (`scheduler/`): `POST /submissions/{id}/regrade` and `POST
  /assignments/{id}/regrade` queue a submission, or every submission of an assignment, for grading
  again without a new submission or a change of `submitted_at`, and `DELETE /submissions/{id}`
  cancels a `QUEUED` one; a `RUNNING` submission cannot be cancelled. A regrade of a submission whose
  file the retention job deleted answers `410` (FR-16, FR-17).
- Submission code (`scheduler/`): `GET /submissions/{id}/code` returns the stored source to its
  owner, to the lecturer of the Course and to an administrator; anyone else gets `404`, and a file
  deleted by the retention job answers `410` (FR-20, NFR-13).
- Test case YAML (`scheduler/`): `POST /assignments/{id}/testcases/import` and `GET
  /assignments/{id}/testcases/export` read and write the YAML format of SRS 7.3 (FR-03).
- Grade recap (`scheduler/`): `GET /assignments/{id}/results` lists every student's score with
  `is_late` and `stale_grade`, and `GET /assignments/{id}/results/export` downloads it as CSV, for
  the lecturer of the Course and administrators (FR-11).
- Dashboard: the YAML of the questions is now per assignment, as the lecturer asked after the UAT of 12 Dec
  2026. The Soal tab has "Ekspor YAML" and "Impor soal" next to "Tambah soal". The import dialog explains
  the rules (a title that exists is updated, a new title is created, questions the file does not mention are
  kept, one bad entry changes nothing), downloads or shows the example file that the server serves, and lists
  after the import how many questions and test cases were created, updated or left as they were. The
  per-question "Ekspor YAML" and "Impor test case dari YAML" are removed from the Test case tab, which
  points to the Soal tab. Needs the scheduler endpoints of the YAML-per-assignment change.
- Administrator endpoints (`scheduler/`): `GET /admin/audit-logs` (sandbox violations with the syscall
  number and the user), `GET /admin/queue` (queue depth and workers), and `GET` and `PUT
  /admin/rate-limits` (the FR-14 thresholds) (FR-12, FR-13, FR-14).
- Dashboard (`frontend/`): the Course and enrollment screens, lecturer assignment and test case
  management with resource limits and YAML import/export, submission history and detailed reports
  from the real API, cancel with a confirmation, the code view, the grade recap with CSV export and
  regrade, and the administration page with users, roles, queue, rate limits and the audit log
  (FR-02, FR-03, FR-06, FR-09 to FR-12, FR-14, FR-16 to FR-20). Confirmation dialogs trap keyboard
  focus. The dashboard accepts the status-only polling responses of the API.
- OpenAPI (`docs/openapi.yaml`): every route the backend registers is documented, and a test fails
  when a registered route is missing from the document.
- Grading pipeline (`scheduler/`): the Grading Harness runner, which keeps the assignment definition
  off the command line and checks the report; the grading store, which moves a submission through
  `QUEUED`, `RUNNING` and `COMPLETED` or `FAILED` and writes results and audit rows in one
  transaction; and the worker pool, with panic recovery, a backstop deadline, reconciliation of
  lost submissions, and a sweep of what dead sandbox runs left behind.
- Scheduler process (`scheduler/cmd/autograder`): applies the migrations at start-up, prepares the
  delegated cgroup, and runs the worker pool next to the API, with one shutdown for both. Grading is
  configured through `WORKERS`, `CODE_DIR`, `HARNESS_COMMAND` and `SANDBOX_EXEC`; `WORKERS=0` runs the
  API alone. Logs are JSON lines.
- Backend install steps (`infra/README.md`): PostgreSQL with peer authentication, the Harness in its
  own virtual environment, the environment file and the unit, as run on the campus server; and
  `infra/smoke-test.sh`, which pushes three submissions through the installed pipeline and checks
  their scores, the audit rows, `/healthz` and the leftover cgroups.
- Database backup (`infra/`): a systemd timer that runs `pg_dump` every day at 02:30 WIB as the
  `postgres` user and keeps the dumps of the last 14 days, with the steps to check a backup by
  restoring it and to restore the database (SRS 13.4, NFR-13).
- Load test (`infra/loadtest/`): `seed.sh` registers up to 999 student accounts through the API and
  enrolls them in a load-test course, then reports, resets and removes the load-test submissions.
  The k6 scripts measure each submission until its final WebSocket frame (SRS 11.4): `submit.js`
  against NFR-01a at 5, 10 and 30 accounts and NFR-01b at 60 and 100, `ratelimit.js` against FR-14
  with 200 submissions in a row from one account, and `fairness.js` against FR-13 with one account
  flooding the queue.
- Submission file expiry (`scheduler/`, `infra/`): `autograder expire-code`, run daily by a systemd
  timer, deletes the stored files of submissions whose assignment closed more than a year ago and
  keeps their grades, recording the deletion in the new `submissions.code_deleted_at` (NFR-13,
  SRS 13.4). `--dry-run` counts them.
- Nginx site (`infra/nginx/autograder.conf`): serves the dashboard build, proxies `/api/`, `/ws/` and
  `/healthz` to the backend on loopback, limits upload and body sizes, and sets a
  Content-Security-Policy; plain HTTP until a DNS name exists, with the HTTPS steps in
  `infra/README.md` (SRS 13.2). The smoke test now uploads its programs through
  `POST /api/v1/submissions`, checks that a second upload is refused with `429`, and can run through
  Nginx with `API=http://127.0.0.1`.
- Isolated database for the UAT (`infra/uat-db.sh`, SRS Bagian 11.5): `start` creates a new `uat_`
  database and a directory for its submission files, points the backend unit at them through a
  systemd drop-in, and proves from PostgreSQL's list of connections that the backend uses that
  database only, or goes back to production; `seed` creates the UAT administrator; `finish` saves a
  dump and points the backend at production again; `drop` deletes a finished UAT database.
- Coverage gates in CI (NFR-07): the scheduler job counts statements with `-coverpkg=./...` and fails
  below 70 %, the grader job runs `pytest --cov` and fails below 90 % (statements and branches), and the
  frontend job runs the tests with `--coverage` against the thresholds in `vite.config.js` (80 %
  statements and lines, 75 % branches, 85 % functions). Measured today: 77 %, 98 % and 86 %.
- Off-server copy of the database backup (`infra/`, NFR-13): the backup unit exports its newest three
  dumps to a group-readable directory when it exists, and `infra/offsite-pull.sh`, run on the
  administrator's computer, pulls them over ssh into a git-ignored folder, checks them, and warns
  when the newest dump is over 36 hours old.
- Practice assignments and pre-tests (migration 000010, `assignments.kind`, `max_attempts`): an assignment is `GRADED` (every existing one), `PRACTICE` (latihan: not graded, any number of attempts) or `PRETEST` (not graded, at most `max_attempts` per student, whatever the administrator's per-assignment quota is). A practice assignment or a pre-test may have no deadline and is then always open; a graded one still needs both. The lecturer form has a "Jenis" section, and the assignment lists and pages say when an assignment is not graded. `deadline_at` and `late_until_at` are null together for an assignment that is always open.
- Several questions per assignment (migration 000011, `questions` table): an assignment has one or more questions, each with its own statement, languages, code rules, resource limits and test cases. A submission belongs to one question (`question_id`; the API answers `question_required` to an upload of an assignment with several questions that names none). The assignment score is the sum over its questions of each question's best graded submission. Rate limits (FR-14) and the pre-test attempt limit count per student per question; deadlines stay on the assignment. The lecturer has a "Soal" tab to add, change and delete questions, and the test cases tab works on a chosen question; the student picks the question on the submit tab.
- **Breaking:** the assignment-scoped `GET`/`PUT /api/v1/assignments/{id}/resource-limit` and `/api/v1/assignments/{id}/testcases*` routes are removed. Use `GET`/`POST /api/v1/assignments/{id}/questions`, `GET`/`PUT`/`DELETE /api/v1/questions/{id}`, `GET`/`PUT /api/v1/questions/{id}/resource-limit` and `/api/v1/questions/{id}/testcases*`. An assignment no longer has `language` or `code_rules`: a `PUT` that sends a valid `language` or `code_rules` gets `400 invalid_request`, and the assignment carries `question_count`. A test-case YAML document names its question under `question:`.
- Assignment results (`GET /api/v1/assignments/{id}/results` and its CSV export): one cell per live question, the assignment's `total_score` and `max_score`, and `best_submission` is replaced by `questions`. The CSV header is `name,email,total_score,max_score,latest_status` followed by `q<position>_score,q<position>_max` for each question.
- Migration 000011 keeps existing data: each assignment's language and code rules become its question 1. The questions table allows code rules for Python only, so the rules of a non-Python assignment are dropped; the migration prints a `NOTICE` for each. The down migration refuses while any assignment has more than one question.
- Several languages per question (migration 000012): a question accepts one to three of Python, JavaScript and TypeScript, stored in `questions.languages`. The lecturer ticks the languages a question accepts and at least one is required. A student with a question in several languages picks one on the submit tab, and the upload carries it as the `language` form field. The file must have that language's extension. Each submission stores its language in `submissions.language`, so a later change to the question's languages leaves it alone and the grader runs the language the file was submitted in. Removing a language stops new submissions in it. Code rules are allowed only when Python is the only language.
- **Breaking:** a question takes `languages` (an array) instead of `language`, in the assignment create body and in the question create and update bodies. Question and submission responses carry `languages` and `language` the same way. The upload answers `400 language_required` when a question with several languages gets no `language`, and `400 language_not_allowed` for a language the question does not accept. The `409 language_locked` answer is removed: a language can be changed at any time. Code rules with a language other than Python only get `400 invalid_code_rules`.
- Migration 000012 changes the schema: `questions.language` becomes `questions.languages` (backfilled as a one-item array), and `submissions.language` is added and backfilled from the question. Before this, a language could not change once a question had submissions, so each existing submission already has its question's language. The down migration refuses while any question accepts more than one language, because keeping only the first would drop the others silently.
- Question YAML schema_version 2 (`scheduler/`, `frontend/`): the export of a question (`GET /questions/{id}/testcases/export`) now writes `languages` and `code_rules` as well as its title, resource limit and test cases, and the import (`POST /questions/{id}/testcases/import`) applies them, so a question can be copied to another one with the languages it accepts and the constructs and names it forbids. A version 1 file is still accepted; it cannot carry the two keys and leaves them as they are, and so does a version 2 file that leaves them out. The import checks them like the question endpoints do (one to three known languages; code rules only when Python is the only language the question will have, judged on the file's languages or, when the file has none, the question's) and applies them in the same transaction as the limit and the test cases, so a refused file changes nothing: 400 `invalid_yaml` for a document error, 400 `invalid_code_rules` when the rules do not fit the languages. The answer gains `languages_changed` and `code_rules_changed`; a change writes `QUESTION_UPDATED` (with `source: yaml_import`) besides `TESTCASES_IMPORTED`, and a file that changes nothing writes nothing. The dashboard reports the change under the import form and reloads the questions. No migration; an older server refuses a version 2 file, which is what `schema_version` is for. Several questions of one assignment need no new format: each question has its own file.
- Node.js and TypeScript in the sandbox suite (`sandbox/tests/adversarial.py`, NFR-07, SRS 11.3): the classes `NodeJs` and `TypeScriptCompile` run `node main.js` and the `tscompile.js` compile phase under `sandbox-exec` with the limits and filters of the Harness: stdin, exit codes, CPU, wall-clock, memory outside and inside the V8 heap, output and child-process bombs, the denied `socket` call with its number, the invisible host filesystem, no capabilities, workers (`clone3` soft denial), the soft-denied `io_uring_setup` at start-up, and a TypeScript type error and its emitted JavaScript. CI installs Node 24 and the pinned `typescript` and `@types/node` under `/usr/local` and sets `SBX_REQUIRE_NODE=1`, so a missing tool fails the job instead of skipping the tests. Before this, only Python was exercised.
- Readiness and watchdog for the backend unit (SRS 13.2): `Type=notify` with `WatchdogSec=30`. The binary
  says `READY=1` once it accepts connections and sends a heartbeat every 15 s, but only while its own
  `/healthz` answers and every grading worker is alive, so a hung server or a pool that lost workers is
  restarted by systemd, which `Restart=on-failure` alone did not do. A database that does not answer does
  not stop the heartbeat. A new binary runs under the old unit; install the unit after the binary
  (`infra/README.md`, "Upgrading and rolling back").
- Test: one test has an administrator make every kind of change to a course, assignment, question, test
  case and enrollment (SRS FR-12) and checks that each leaves an audit row naming the administrator, not the
  lecturer who owns the course. Nothing in the behaviour changed; the audit log was already right.
- Dashboard (`frontend/`): new look and shell, phase 2 of the interface redesign (foundation only; the pages
  keep their content and move to the new components role by role in the next pull requests).
  - Shell: a tinted frame with a side menu per role and the page on a white sheet inset from the edge. Below
    1024 px the side menu becomes a bar that floats over the page (translucent with a blur, solid when the
    browser lacks `backdrop-filter` or the user asks for less transparency) and a sheet menu from the left
    (a dialog with a focus trap, Escape, and a click on the scrim to close). Skip link to the page content.
  - Theme: new tokens (`primary`, `on-primary`, `bar`), teal accent, near-black main button, neutral grey dark
    theme instead of navy; contrast pairs for the new tokens are tested. IBM Plex Sans and IBM Plex Mono replace
    Mona Sans and Google Sans Code (Fontsource, still served from this site, so the CSP is unchanged). Controls
    are 36 px with a fine pointer and 44 px with a coarse one (WCAG 2.5.8 and NFR-11). Figures in tables align.
  - Components: `components/ui/` (Button, ButtonLink, IconButton, Panel, EmptyState, Skeleton, PageHeader) and
    one icon module (lucide, ISC licence, inline SVG). An error boundary keeps the shell and shows a message
    instead of a blank page when a page fails to render.
  - Bundle: every page behind the sign-in loads on first visit and the code editor loads the language it needs,
    so no chunk is above 500 kB; assets are never inlined as `data:` URLs (the CSP has no `data:` source).
    New favicon.
- Frontend (interface redesign, student): the code a student types is kept as a draft in the browser, one per
  user, assignment, question and language, so it survives reading the problem and coming back, a reload and an
  expired sign-in. It is written shortly after the last keystroke and when the form is left, holds at most 40
  drafts of at most 256 KB for 30 days, never leaves the browser, and is deleted on Logout and after a password
  change.
- Frontend (interface redesign, student): on a screen 1024 px wide or more the assignment page is a workspace,
  the problem on the left and the code editor on the right, so the statement does not have to be remembered across
  tabs. A divider between them moves by dragging or with the arrow keys (Home and End jump to 30 % and 70 %) and
  is remembered; "Soal" and "Kirim kode" become one tab, "Ruang kerja", and both addresses open it. The link
  "Kirim kode untuk soal N" is dropped next to the editor for a single question. On a narrower screen nothing
  changes.
- Frontend (interface redesign, student): the history page can be narrowed by assignment (asked of the API,
  with the page number back at 1) and by status (the page that came back, said so when there is another page),
  each submission links to its assignment, loading shows placeholders, and an empty history offers a way to the
  assignment list. Cancelling a queued submission now asks first on the assignment's own "Submission saya" tab
  as well, with the same dialog as the history page (it cancelled at once there before).
- Frontend (interface redesign, lecturer): a new question no longer starts with six empty limits. The form
  shows suggested values, 1 s CPU, 128 MB, 8 processes, 5 s, 64 KB output and 32 MB tmpfs for Python, and 2 s,
  256 MB, 16 processes, 10 s for a question that takes JavaScript or TypeScript (Node.js needs more to start).
  While the question is being created, adding or removing Node.js moves the limits to the matching values as long
  as the lecturer has not changed them; "Isi nilai usulan" applies them on request. The values are shown and saved
  as explicit numbers, and the limits of an existing question are never changed by the form.
- Frontend (interface redesign, admin): the administration is one screen per job under `/admin`: Pengguna,
  Impor akun, Antrian dan worker, Batas laju and Audit log, with a tab row (`/admin` opens the users, and
  that is now where an administrator starts). Users can be searched by name or email and filtered by role
  (the `q` and `role` parameters of the API), a role is changed in one place and only after a question that
  names both roles, and the "Menunggu ganti kata sandi" badge no longer wraps. The audit log can be filtered by
  event and by day (WIB), names the actor instead of a number, shows the events in Indonesian beside the API
  name, and links the submission. The queue refreshes itself every 15 seconds and shows the dead-worker
  warning first. The account import stays mounted while another screen is open, so the one-time passwords it
  holds are not thrown away by a click on another tab.

- Frontend (interface redesign, documentation and audit): `frontend/README.md` describes the shell, the
  command palette, the theme (IBM Plex, one accent, where shadow and transparency are allowed) and the
  current routes; the NFR-11 report has a new section with a measurement of every screen at 360, 768 and
  1280 px (no overflow, unnamed control, unlabelled field or heading problem in 84 combinations) and says
  what was not measured again (44 px targets, screen reader); the keyboard checklist has rows for the skip
  link and the palette. A pass with axe-core against a real backend (3 roles, both themes, 1280 and 390 px,
  100 page states) found two problems, now fixed: the accessible names of the "Rekap nilai & CSV" and
  "Kelola" (test case) links did not contain their visible text (WCAG 2.5.3), and the scrolling table of the
  audit log could not be reached with the keyboard. Five links under 24 px (the "Kelola" link of the
  question table, the breadcrumb links, the submission link of the audit log, the assignment title on a
  phone) are now at least 24 px tall.

- Frontend (lecturer): a question is added or changed in a drawer on the right edge instead of a form
  under the table, so the table stays in view and the form has the whole height. The drawer is a dialog
  (focus starts in the title field and is kept inside, Escape closes it, focus returns to the button that
  opened it). Escape and the close button ask before throwing away what was typed; Batal closes at once;
  a click beside the drawer does not close it, so a stray click cannot lose the form. A refusal while
  saving is shown inside the drawer.
- Frontend (lecturer): the question form follows the lecturer's review after the UAT of 12 Dec 2026. Every
  language checkbox can be unchecked, including the last one; saving a question or creating an assignment
  with none checked is refused with "Pilih minimal satu bahasa untuk soal ini." instead of the box being
  locked. The code rules section is shown only while Python is the only language, with a one-line reason
  when Python is checked next to another language; a question with other languages is saved without rules,
  which is what the API accepts. The rules help text is shorter, and "Nama yang dilarang" is now "Library
  atau fungsi yang dilarang".

- Docs: the temporary course copies in `docs/submission/` (SRS v1.7 and the midterm progress report as PDF) are
  removed from the tree, as their README said they would be; the root README no longer lists Evan William
  (who left in Week 9) in the team table or as owner or backup in the sandbox and scheduler READMEs, and it
  says that the roadmap is the original plan.

### Fixed

- Scheduler: a whole assignment can be exported to and imported from one YAML file (schema_version 3), as the
  lecturer asked after the UAT of 12 Dec 2026. `GET /assignments/{id}/questions/export` writes every question
  that is not deleted, in order, with its description, languages, code rules, resource limit and test cases
  (hidden ones included, so only the Course owner and an admin may call it). `POST
  /assignments/{id}/questions/import` reads such a file, up to 50 questions, in one transaction: a question
  is matched to one of the assignment by its title and updated like the single-question import does (test
  cases by `external_id`), or created after the last one when the title is new, which then needs a
  description, languages and a resource limit. Questions the file does not mention are kept, a title shared
  by two questions cannot be matched, and one bad entry changes nothing. `GET /question-import-template`
  returns an annotated example that a test parses with the same code as an upload. The single-question
  endpoints and the version 1 and 2 files are unchanged.
- Choosing "Lanjut mengedit" in the question drawer, after being asked whether to discard what was typed,
  puts the cursor back in the field the user was in (the title field when the question came from the close
  button). The question and its button disappear together, so the cursor used to fall to the page behind the
  drawer and the next Tab started from the top of the page. Found in a real-browser pass on the local stack.
- Frontend (interface redesign, command palette): Ctrl+K (⌘K on a Mac), or the "Cari cepat" button in the side column
  and the bar of a phone, opens a search to jump to a screen. It finds the pages of the role, the assignments
  (a student's own; for staff those of every Course, and each one's grade recap), the Courses for staff, the
  screens of the administration and, once two letters are typed, the accounts that match (administrators:
  the server is asked, and the user list opens filtered to that account), and the settings (theme, sign
  out). The buttons that open it are named "Cari cepat". Words are matched anywhere in the name, the start of a word first. It is a
  combobox: the arrow keys move the highlight, Enter opens it, Escape closes it and gives the focus back.
  It stays shut while another dialog is open, and when the lists cannot be loaded the pages and settings
  still work and a note says what is missing.
- Docs: the load test of the final build (`docs/qa/load-test-final.md`), a re-run of the adversarial suite, the
  list of the lecturer's UAT revisions with the PRs that answer them (`docs/uat/hasil-uat-dosen.md`), and the
  NFR-11 items that the UAT changes left unmeasured.
- Frontend (touch): with a coarse pointer every control is now at least 44 px high, as NFR-11 asks. The rule
  that raised them sat inside `@layer base`, so every control with a size class (`min-h-9`, 36 px: buttons,
  fields, filters, row actions; `min-h-6`, 24 px: breadcrumb and audit links) kept that size on a phone, 45
  controls on the 46 screens measured. The rule now sits outside the layers and a test fails if a component
  uses a `min-h-*` class under 44 px that the rule does not name. The links to an assignment in "Perlu
  dikerjakan" and in the history, and the "Kelola" and "Kode" links, are real targets too, and a disclosure
  ("Impor mahasiswa dari CSV") has its height from padding. Mouse and keyboard layout is unchanged.
- Dashboard (`frontend/`): `react-router` and `react-router-dom` 7.18.4 -> 7.18.7, which fix two advisories
  `npm audit` reported as high (a denial of service through route-manifest expansion and a prototype pollution in
  the turbo-stream deserializer). Both are in server-side rendering; this single-page app does not render on a
  server, so it was not exploitable here. `npm audit` now reports 0 vulnerabilities.
- The last active administrator can no longer be demoted (`PUT /admin/users/{id}/role` answers 409 `last_admin`), by themselves or by anyone else, so nobody can lock the platform out by changing roles; before this only disabling was protected. An administrator may still demote themselves while another active administrator remains, and two administrators demoting each other at the same moment cannot both succeed.
- Dashboard (`frontend/`): a dialog can be dismissed with Escape as soon as it comes back from a state in which it could not be (for example the reset-password dialog once the new password shows). `FocusTrapDialog` kept its dismiss handler in a ref that a passive effect updated, so Escape pressed in the moment between the new content appearing and that effect running was ignored; it is now updated in a layout effect. This also removes a flaky test that failed once in CI.
- Recap (FR-11, FR-21): only `GRADED` assignments have scores. On a `PRACTICE` or `PRETEST` assignment the recap and the CSV keep the submission count and the latest status but leave the total and the per-question scores empty, so practice and pre-test attempts no longer add to a student's grade. The recap response carries `kind`, and the dashboard shows "Tidak dinilai" in those cells. Per-submission feedback is unchanged. `scheduler/README.md` describes the rate limits per question, as the code enforces them (FR-14); it said per assignment.
- Dashboard (`frontend/`): fixes from the browser pass. The report of a `RULE_VIOLATION` or `COMPILE_ERROR` result no longer claims the program printed nothing or ran for 0 ms and 0 KB, because it never ran. The assignment form warns that Node.js languages need about 128 MB of memory and 16 processes. After the server refuses a language change, the select shows the saved language again. Both assignment lists show the language, and the admin panel is titled "Audit log keamanan dan administrasi".
- Dashboard (`frontend/`): "Submission saya" on an assignment and the "Riwayat Submission" page show the language each submission was made in, since a question can allow several.
- Submission rate limit (`scheduler/`): a 429 from the minimum-interval rule (FR-14) now sends `Retry-After`
  in whole seconds, rounded up like the message, so the dashboard can count down; the other rate-limit
  refusals send no header because their wait is unknown.
- Submission file expiry (`scheduler/`): `autograder expire-code` now also clears `results.actual_output` and
  `results.error_message` of the submissions whose file it deletes, in the same transaction, so what a student's program printed
  does not outlive the file (NFR-13, "berkas hasil"); verdicts, scores and timings stay.
- Dashboard (`frontend/`): clarify that `EXACT` test-case matching includes trailing newlines,
  focus and re-announce repeated lecturer form feedback, clear assignment fields after creation while
  retaining the selected assignment's limits for editing, hide pagination controls for single-page
  student lists, preserve live grading status if a later upload is rejected, refresh recap rows during
  regrading, and explain visible failure verdicts and empty output without revealing hidden-case
  details (issues #129–#134).
- Dashboard (`frontend/`): the test-case form now defaults the match mode to `WHITESPACE_INSENSITIVE`, so a
  lecturer who types the expected output without a trailing newline no longer fails every correct
  submission (#129). `EXACT` is still offered and is sent as chosen; the UAT scenario now says to pick it.
- Docs: the root README describes the project as it is: past acceptance testing and not just planned,
  several questions per assignment, Python, JavaScript, and TypeScript, code rules for Python-only questions,
  and links to each component's README instead of saying that build instructions will come.
- Dashboard (`frontend/`): students work per assignment, like a problem on Codeforces. **Daftar Assignment**
  shows each Course as a table of assignments with both deadlines and the latest submission, without upload
  forms. Each assignment has a page with three views: the problem (limits, a Markdown statement, every
  visible test case as an example with copy buttons), a submit view (a Python editor, CodeMirror 6, or a
  `.py` file; live status; a late warning after the deadline; no form after the late deadline; a countdown
  when the API sends `Retry-After`), and the student's own submissions for that assignment with reports in
  place and cancel while queued. API errors carry the HTTP status and the `Retry-After` seconds. New
  dependencies: `@codemirror/*` and `react-markdown` with `remark-breaks`; the editor and the Markdown
  renderer load on first use.
- Dashboard (`frontend/`): the test-case report now shows the input and the expected output of a visible
  test case next to the program output; the API already sent them, the dashboard dropped them. The report also
  says when the output was cut at the output limit, and explains a failed import (only the Python standard
  library is available). Students and lecturers use one shared layout; hidden test cases still show only
  status, score, time and memory (FR-03, FR-10).
- Dashboard and API: a submission now says which question it answers. The API gives `question_position` and
  `question_title` for a submission in the upload answer, the list and the detail (also for a question deleted
  since); "Submission saya" shows a "Soal" column on an assignment with more than one question, and the history
  page names the question. Before, a student could not tell the submissions of question 1 and question 2 apart.
- Dashboard: the confirmation under the submit form follows the live status. It said "sedang diantrekan untuk
  dinilai" for good, even after the badge showed "Selesai"; it now says running, finished, failed or cancelled
  (and keeps the late mark).
- Dashboard (`frontend/`): three defects found while auditing the lecturer and student screens. (1) Deleting the
  last question of an assignment no longer blanks the "Test case" tab: it says the assignment has no question
  and points to the "Soal" tab (before, `question.position` of `null` threw and React unmounted the whole app).
  (2) Deadlines are entered and shown in WIB (UTC+7, SRS Bagian 7) whatever time zone the browser uses; the form
  read and wrote them in the browser's zone, so a lecturer in another zone saved a different instant than the
  one on screen. (3) The assignment description a lecturer edits under "Pengaturan" now reaches students of a
  single-question assignment: the problem page shows it as "Deskripsi assignment" as soon as it differs from the
  question's own statement (it was shown only when there were two or more questions).
- Scheduler (FR-22): the last question of an assignment can no longer be deleted (`DELETE /questions/{id}` answers
  409 `last_question`). An assignment with no question cannot be submitted to and its test case tab had nothing to
  show. The assignment row is locked before the count, so two requests that delete the last two questions at the
  same time cannot both succeed.
- Frontend (interface redesign, lecturer): the "Hapus" button is no longer offered on the only question of an
  assignment; the row says "Soal terakhir" and the list explains that an assignment always keeps at least one
  question (the server already refused it with 409 `last_question`). Mock mode refuses it with the same message.
- Frontend (interface redesign, lecturer): the Course page is a list with a detail beside it (one column on a
  phone). "Course baru" opens the create form in a dialog that keeps its messages next to the fields (the form
  used to sit above the list and show errors far from it). "Keluarkan" asks first, naming the student and the
  Course and saying that submissions stay saved (it removed the student at once). Loading shows placeholders,
  and having no Course offers to create one.
- Frontend (interface redesign, authentication and profile): the sign-in and register pages are split from
  1024 px, the form on one side and a sample grading result (the test strip and a verdict list, made-up data
  drawn with the real components) on the other; on a phone it is one column. After registering, the sign-in
  page says the account was created; after signing in the user lands on the screen they were sent away from
  (an expired session, a link to a screen behind the sign-in), never on another address and never after
  signing out on purpose. After a password change the sign-in page says to use the new password. The words
  are the same everywhere (Masuk, Daftar, Keluar, Kata sandi). The profile has three sections: Akun (facts and
  the name), Tampilan (theme), and Keamanan (password change with a field to repeat the new password).
- The lecturer workflow test waits for the recap request instead of reading it the moment the page heading
  appears. On a slow runner the heading is drawn before the request is sent, so the check failed on `develop`
  at #215 although the page was correct (the same test passed three times in a row locally).
- `infra/README.md` ("Upgrading and rolling back"): the case the rehearsal of 12 Nov 2026 left open, an upgrade
  that brings migrations, is now written down from a rehearsal of schema 8 to 12 on a scratch database: the
  previous binary does not start on a migrated database, and the way back is the dump or the down migrations,
  with what each does to the data.
- Frontend (sign-in page): on a screen 1024 px wide or more, the sign-in page shows a dark teal photograph of
  glass cubes (the boxes the code runs in) on the right instead of the plain panel, with the sample grading
  result on a frosted panel over it, a flat dark layer over the photo so the text stays readable, and
  "Autograder" beside the mark. The form lost its box and its fields and button are 44 px high. The photograph
  is "Abstract cubes" by Pawel Czerwinski from Unsplash (Unsplash licence, 83 KB, served by the dashboard
  itself, so the content security policy is unchanged); it is decoration, hidden from assistive technology,
  and loaded lazily so a phone does not download it. The panel is solid where the browser cannot blur or the user
  asks for less transparency. Register and the first-password page keep their old look.

- Smoke test and load-test seed (`infra/smoke-test.sh`, `infra/loadtest/seed.sh`): both work with the
  questions schema (migration 11 and later). They made the assignment's resource limit and test cases with
  `assignment_id`, which no longer exists there, so on a server that runs the current build the smoke test
  that the upgrade steps end with, and the seed of the load test, failed at once. Each load-test or smoke
  assignment now gets one question that carries the limit and the test cases, and `clean` removes them; on a
  database before migration 11 both do what they did. Checked on schema 12 with the running backend (smoke
  test passed with every check; seed, one real submission graded 100/100, report, reset, clean, nothing
  left behind) and on schema 8 (seed and clean).
- The history test "shows the server message and reloads when the submission already started" waits for the
  cancel button to leave instead of checking it the moment the new status text appears. On a slow runner the
  check ran before the reloaded row replaced the old one, and failed on the pull request of 9 Dec 2026 that
  changed only documents. The failure did not reproduce locally (6 runs alone, 6 in parallel, with and without
  the change), so the cause is read from the CI log and not proven by a test that fails before.
- Frontend (student): the workspace no longer shows a "Deskripsi assignment" section above the questions
  (the lecturer's review after the UAT of 12 Dec 2026). An assignment with several questions repeated the
  text of its first question there, because a new assignment's first question starts from the same
  description. Each question still shows its own statement, limits, rules and examples, and the lecturer's
  preview, which is the same view, follows. The description stays a field of the assignment's settings.
