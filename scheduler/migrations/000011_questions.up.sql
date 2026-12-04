-- Several questions per assignment (lecturer request of 4 Dec 2026).
--
-- An assignment is the container a deadline belongs to; a question is one problem in it. A question has
-- its own statement, language, code rules, resource limits and test cases, and is graded on its own:
-- a submission belongs to one question. The assignment keeps its title, description, kind, deadlines
-- and attempt limit. The deadlines apply to every question.
--
-- Every existing assignment becomes question 1, with the title, description and language it had and,
-- for Python, its code rules; its resource limit, test cases and submissions move to that question. Deleting a question is a
-- soft delete (is_deleted) while submissions or results point at it, as for test cases.

CREATE TABLE questions (
	id                    bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	assignment_id         bigint      NOT NULL REFERENCES assignments (id) ON DELETE CASCADE,
	-- 1 for the first question; positions are never reused, so a deleted question keeps its number.
	position              integer     NOT NULL CHECK (position > 0),
	title                 text        NOT NULL CHECK (title <> ''),
	description           text        NOT NULL DEFAULT '',
	language              text        NOT NULL DEFAULT 'python'
	                                  CHECK (language IN ('python', 'javascript', 'typescript')),
	forbidden_constructs  text[]      NOT NULL DEFAULT '{}'
	                                  CHECK (forbidden_constructs <@ ARRAY['for', 'while', 'comprehension', 'import']::text[]),
	forbidden_names       text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(forbidden_names) <= 20),
	is_deleted            boolean     NOT NULL DEFAULT false,
	created_at            timestamptz NOT NULL DEFAULT now(),
	updated_at            timestamptz NOT NULL DEFAULT now(),
	UNIQUE (assignment_id, position),
	-- Lets a submission name its question and its assignment in one foreign key, so the two cannot disagree.
	UNIQUE (id, assignment_id),
	CHECK (language = 'python' OR (cardinality(forbidden_constructs) = 0 AND cardinality(forbidden_names) = 0))
);
CREATE INDEX questions_assignment_id_idx ON questions (assignment_id);
CREATE TRIGGER questions_set_updated_at BEFORE UPDATE ON questions FOR EACH ROW
	WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION set_updated_at();

-- Question 1 of every existing assignment. Code rules are for Python only: the application has refused
-- them for any other language, so a row that still has some (written before that check) loses them here,
-- with a notice, rather than stopping the migration.
DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM assignments
		WHERE language <> 'python' AND (cardinality(forbidden_constructs) > 0 OR cardinality(forbidden_names) > 0);
	IF n > 0 THEN
		RAISE NOTICE '% assignment(s) in a language other than Python had code rules; the rules were dropped', n;
	END IF;
END
$$;
INSERT INTO questions (assignment_id, position, title, description, language, forbidden_constructs, forbidden_names)
SELECT id, 1, title, description, language,
	CASE WHEN language = 'python' THEN forbidden_constructs ELSE '{}' END,
	CASE WHEN language = 'python' THEN forbidden_names ELSE '{}' END
FROM assignments;

-- The code rules and the language are the question's now.
ALTER TABLE assignments
	DROP CONSTRAINT assignments_language_check,
	DROP CONSTRAINT assignments_forbidden_constructs_check,
	DROP CONSTRAINT assignments_forbidden_names_check,
	DROP COLUMN language,
	DROP COLUMN forbidden_constructs,
	DROP COLUMN forbidden_names;

-- Resource limits: one per question.
ALTER TABLE resource_limits ADD COLUMN question_id bigint REFERENCES questions (id) ON DELETE CASCADE;
UPDATE resource_limits r SET question_id = q.id
	FROM questions q WHERE q.assignment_id = r.assignment_id AND q.position = 1;
ALTER TABLE resource_limits
	ALTER COLUMN question_id SET NOT NULL,
	ADD CONSTRAINT resource_limits_question_id_key UNIQUE (question_id),
	DROP COLUMN assignment_id;

-- Test cases belong to a question.
ALTER TABLE test_cases ADD COLUMN question_id bigint REFERENCES questions (id) ON DELETE CASCADE;
UPDATE test_cases t SET question_id = q.id
	FROM questions q WHERE q.assignment_id = t.assignment_id AND q.position = 1;
ALTER TABLE test_cases
	ALTER COLUMN question_id SET NOT NULL,
	ADD CONSTRAINT test_cases_question_external_id_key UNIQUE (question_id, external_id),
	DROP COLUMN assignment_id;

-- Submissions are graded against one question. The composite foreign key keeps the assignment of the
-- submission and the assignment of its question the same.
ALTER TABLE submissions ADD COLUMN question_id bigint;
UPDATE submissions s SET question_id = q.id
	FROM questions q WHERE q.assignment_id = s.assignment_id AND q.position = 1;
ALTER TABLE submissions
	ALTER COLUMN question_id SET NOT NULL,
	ADD CONSTRAINT submissions_question_assignment_fkey
		FOREIGN KEY (question_id, assignment_id) REFERENCES questions (id, assignment_id) ON DELETE RESTRICT;
-- Rate limits and attempt limits count a student's submissions to one question (FR-14).
CREATE INDEX submissions_user_question_idx ON submissions (user_id, question_id, submitted_at DESC);
