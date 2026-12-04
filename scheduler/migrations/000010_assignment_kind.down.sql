-- Reverses 000010_assignment_kind.up.sql.
--
-- Going back would turn every practice assignment and pre-test into a graded one, and an assignment
-- without a deadline cannot be given one that means anything. It therefore stops while any assignment
-- is not GRADED. Delete those assignments, or change them to graded ones with a deadline, first.
DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM assignments WHERE kind <> 'GRADED' OR deadline_at IS NULL;
	IF n > 0 THEN
		RAISE EXCEPTION 'cannot drop assignments.kind: % assignment(s) are not graded or have no deadline', n
			USING ERRCODE = 'restrict_violation';
	END IF;
END
$$;

ALTER TABLE assignments
	DROP CONSTRAINT assignments_schedule_check,
	DROP CONSTRAINT assignments_max_attempts_check,
	DROP CONSTRAINT assignments_kind_check,
	DROP COLUMN max_attempts,
	DROP COLUMN kind,
	ALTER COLUMN late_until_at SET NOT NULL,
	ALTER COLUMN deadline_at SET NOT NULL;
