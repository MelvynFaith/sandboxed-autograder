-- Reverses 000007_typescript.up.sql.
--
-- A TypeScript assignment cannot be turned into another language: its submissions are source files the
-- other runtimes cannot run. Going back therefore stops while any such assignment exists, as migration
-- 000006 does for non-Python ones, instead of deleting data or relabelling it. Delete those first.
DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM assignments WHERE language = 'typescript';
	IF n > 0 THEN
		RAISE EXCEPTION 'cannot drop typescript: % assignment(s) are TypeScript', n
			USING ERRCODE = 'restrict_violation';
	END IF;
END
$$;

-- Results already written as COMPILE_ERROR cannot stay under the old CHECK. They are rewritten as FAILED:
-- the student's code did not produce a passing result either way, and the score is already 0.
UPDATE results SET status = 'FAILED' WHERE status = 'COMPILE_ERROR';

ALTER TABLE results DROP CONSTRAINT results_status_check;
ALTER TABLE results ADD CONSTRAINT results_status_check CHECK (status IN (
	'PASSED', 'FAILED', 'TIMEOUT', 'MEMORY_LIMIT_EXCEEDED',
	'RUNTIME_ERROR', 'SYNTAX_ERROR', 'SECURITY_VIOLATION', 'RULE_VIOLATION'));

ALTER TABLE assignments DROP CONSTRAINT assignments_language_check;
ALTER TABLE assignments ADD CONSTRAINT assignments_language_check
	CHECK (language IN ('python', 'javascript'));
