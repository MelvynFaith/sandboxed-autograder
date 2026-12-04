-- Practice and pre-test assignments (lecturer request of 4 Dec 2026).
--
-- kind says what the assignment is for. GRADED is every assignment that exists today. PRACTICE (latihan)
-- and PRETEST are not counted toward the grade: the dashboard says so, and a practice assignment takes
-- as many attempts as the student wants (the per-student quota of FR-14 does not apply to it, the
-- one-at-a-time and minimum-interval rules still do). A PRETEST has a limit on attempts per student,
-- max_attempts, that the lecturer sets; no other kind has one.
--
-- A graded assignment has to have a deadline. A practice assignment or a pre-test may have none, which
-- means it is always open: deadline_at and late_until_at are then both NULL, never one of them.
-- Every existing row stays GRADED with the deadlines it has.

ALTER TABLE assignments
	ADD COLUMN kind text NOT NULL DEFAULT 'GRADED',
	ADD COLUMN max_attempts integer,
	ALTER COLUMN deadline_at DROP NOT NULL,
	ALTER COLUMN late_until_at DROP NOT NULL,
	ADD CONSTRAINT assignments_kind_check CHECK (kind IN ('GRADED', 'PRACTICE', 'PRETEST')),
	ADD CONSTRAINT assignments_max_attempts_check CHECK (
		(kind = 'PRETEST') = (max_attempts IS NOT NULL)
		AND (max_attempts IS NULL OR max_attempts BETWEEN 1 AND 1000)
	),
	ADD CONSTRAINT assignments_schedule_check CHECK (
		(deadline_at IS NULL) = (late_until_at IS NULL)
		AND (kind <> 'GRADED' OR deadline_at IS NOT NULL)
	);
