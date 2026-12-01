-- Reverses 000006_assignment_language.up.sql.
--
-- An assignment in another language cannot be turned into a Python one: its submissions are source files
-- the Python Harness cannot run. Going back therefore stops while any such assignment exists, instead of
-- deleting data or leaving rows that claim to be Python. Delete those assignments first.
DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM assignments WHERE language <> 'python';
	IF n > 0 THEN
		RAISE EXCEPTION 'cannot drop assignments.language: % assignment(s) are not Python', n
			USING ERRCODE = 'restrict_violation';
	END IF;
END
$$;

ALTER TABLE assignments
	DROP CONSTRAINT assignments_language_check,
	DROP COLUMN language;
