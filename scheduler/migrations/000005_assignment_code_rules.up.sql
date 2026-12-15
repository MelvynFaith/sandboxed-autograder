-- Code rules of an assignment, and the Result.status that reports breaking one (FR-07).
--
-- A lecturer can forbid language constructs (loops, comprehensions, imports) and names (built-in
-- functions or modules) for one assignment. The Harness checks the student's code against them before
-- it runs any test case. When the code breaks a rule every test case of the submission gets the status
-- RULE_VIOLATION and a score of 0; the submission itself is still COMPLETED, because the pipeline worked.
--
-- Both columns hold the empty array when the assignment has no rule. The names are not constrained in
-- SQL beyond the array type: the API validates them, and the Harness validates them again.

ALTER TABLE assignments
	ADD COLUMN forbidden_constructs text[] NOT NULL DEFAULT '{}',
	ADD COLUMN forbidden_names      text[] NOT NULL DEFAULT '{}',
	ADD CONSTRAINT assignments_forbidden_constructs_check
		CHECK (forbidden_constructs <@ ARRAY['for', 'while', 'comprehension', 'import']::text[]),
	ADD CONSTRAINT assignments_forbidden_names_check
		CHECK (cardinality(forbidden_names) <= 20);

ALTER TABLE results DROP CONSTRAINT results_status_check;
ALTER TABLE results ADD CONSTRAINT results_status_check CHECK (status IN (
	'PASSED', 'FAILED', 'TIMEOUT', 'MEMORY_LIMIT_EXCEEDED',
	'RUNTIME_ERROR', 'SYNTAX_ERROR', 'SECURITY_VIOLATION', 'RULE_VIOLATION'));
