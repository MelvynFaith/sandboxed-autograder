-- Reverses 000011_questions.up.sql.
--
-- Going back folds question 1 into the assignment again, which only works when every assignment has at
-- most one question (deleted ones included). It stops otherwise; move the extra questions' submissions
-- and test cases by hand, or delete those questions, first.
DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM (
		SELECT assignment_id FROM questions GROUP BY assignment_id HAVING count(*) > 1
	) many;
	IF n > 0 THEN
		RAISE EXCEPTION 'cannot drop questions: % assignment(s) have more than one question', n
			USING ERRCODE = 'restrict_violation';
	END IF;
END
$$;

ALTER TABLE assignments
	ADD COLUMN language text NOT NULL DEFAULT 'python',
	ADD COLUMN forbidden_constructs text[] NOT NULL DEFAULT '{}',
	ADD COLUMN forbidden_names text[] NOT NULL DEFAULT '{}';
UPDATE assignments a SET language = q.language, forbidden_constructs = q.forbidden_constructs,
	forbidden_names = q.forbidden_names
	FROM questions q WHERE q.assignment_id = a.id;
ALTER TABLE assignments
	ADD CONSTRAINT assignments_language_check CHECK (language IN ('python', 'javascript', 'typescript')),
	ADD CONSTRAINT assignments_forbidden_constructs_check
		CHECK (forbidden_constructs <@ ARRAY['for', 'while', 'comprehension', 'import']::text[]),
	ADD CONSTRAINT assignments_forbidden_names_check CHECK (cardinality(forbidden_names) <= 20);

DROP INDEX submissions_user_question_idx;
ALTER TABLE submissions DROP CONSTRAINT submissions_question_assignment_fkey, DROP COLUMN question_id;

ALTER TABLE test_cases ADD COLUMN assignment_id bigint REFERENCES assignments (id) ON DELETE CASCADE;
UPDATE test_cases t SET assignment_id = q.assignment_id FROM questions q WHERE q.id = t.question_id;
ALTER TABLE test_cases
	ALTER COLUMN assignment_id SET NOT NULL,
	DROP CONSTRAINT test_cases_question_external_id_key,
	ADD CONSTRAINT test_cases_assignment_id_external_id_key UNIQUE (assignment_id, external_id),
	DROP COLUMN question_id;

ALTER TABLE resource_limits ADD COLUMN assignment_id bigint REFERENCES assignments (id) ON DELETE CASCADE;
UPDATE resource_limits r SET assignment_id = q.assignment_id FROM questions q WHERE q.id = r.question_id;
ALTER TABLE resource_limits
	ALTER COLUMN assignment_id SET NOT NULL,
	ADD CONSTRAINT resource_limits_assignment_id_key UNIQUE (assignment_id),
	DROP CONSTRAINT resource_limits_question_id_key,
	DROP COLUMN question_id;

DROP TABLE questions;
