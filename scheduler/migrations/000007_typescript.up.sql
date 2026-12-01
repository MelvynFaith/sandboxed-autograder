-- TypeScript as an assignment language, and the Result.status that reports a compile failure.
--
-- A TypeScript submission is type-checked and compiled once by the Harness before any test case runs
-- (grader/harness/compile.py). When the code does not compile, every test case of the submission gets
-- the status COMPILE_ERROR and a score of 0, with the first problem and its line as the message. The
-- submission itself is still COMPLETED, because the pipeline worked: the same reasoning as RULE_VIOLATION
-- in migration 000005.

ALTER TABLE assignments DROP CONSTRAINT assignments_language_check;
ALTER TABLE assignments ADD CONSTRAINT assignments_language_check
	CHECK (language IN ('python', 'javascript', 'typescript'));

ALTER TABLE results DROP CONSTRAINT results_status_check;
ALTER TABLE results ADD CONSTRAINT results_status_check CHECK (status IN (
	'PASSED', 'FAILED', 'TIMEOUT', 'MEMORY_LIMIT_EXCEEDED',
	'RUNTIME_ERROR', 'SYNTAX_ERROR', 'SECURITY_VIOLATION', 'RULE_VIOLATION', 'COMPILE_ERROR'));
