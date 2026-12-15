-- Reverses 000005_assignment_code_rules.up.sql.
--
-- Results already written as RULE_VIOLATION cannot stay under the old CHECK. They are rewritten as
-- FAILED: the student's code did not produce a passing result either way, and the score is already 0.
UPDATE results SET status = 'FAILED' WHERE status = 'RULE_VIOLATION';

ALTER TABLE results DROP CONSTRAINT results_status_check;
ALTER TABLE results ADD CONSTRAINT results_status_check CHECK (status IN (
	'PASSED', 'FAILED', 'TIMEOUT', 'MEMORY_LIMIT_EXCEEDED',
	'RUNTIME_ERROR', 'SYNTAX_ERROR', 'SECURITY_VIOLATION'));

ALTER TABLE assignments
	DROP CONSTRAINT assignments_forbidden_names_check,
	DROP CONSTRAINT assignments_forbidden_constructs_check,
	DROP COLUMN forbidden_names,
	DROP COLUMN forbidden_constructs;
