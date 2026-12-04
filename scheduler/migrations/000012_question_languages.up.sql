-- Several languages per question (lecturer request of 4 Dec 2026).
--
-- A question lists the languages a student may submit it in, and every submission stores the language it
-- was made in. The language of a submission is what the grader runs, so changing a question's languages
-- never changes how an earlier submission is graded or regraded. Removing a language only stops new
-- submissions in it.
--
-- The languages are the names in scheduler/internal/language and grader/harness/languages.py; a new language
-- is a new migration that widens both CHECKs.

-- Submissions keep the language they were made in: the question's language today, which is the only one
-- a question has until now.
ALTER TABLE submissions ADD COLUMN language text;
UPDATE submissions s SET language = q.language FROM questions q WHERE q.id = s.question_id;
ALTER TABLE submissions
	ALTER COLUMN language SET NOT NULL,
	ADD CONSTRAINT submissions_language_check CHECK (language IN ('python', 'javascript', 'typescript'));

-- A question's languages: at least one, each a known language. Code rules read Python syntax only, so they
-- are allowed only when Python is the one and only language. The application keeps the list in the order
-- of the language package and without repeats.
ALTER TABLE questions ADD COLUMN languages text[];
UPDATE questions SET languages = ARRAY[language];
ALTER TABLE questions
	ALTER COLUMN languages SET NOT NULL,
	ALTER COLUMN languages SET DEFAULT ARRAY['python']::text[],
	ADD CONSTRAINT questions_languages_check CHECK (
		cardinality(languages) BETWEEN 1 AND 3
		AND languages <@ ARRAY['python', 'javascript', 'typescript']::text[]
	),
	ADD CONSTRAINT questions_code_rules_python_only CHECK (
		languages = ARRAY['python']::text[]
		OR (cardinality(forbidden_constructs) = 0 AND cardinality(forbidden_names) = 0)
	);

-- Dropping the column also drops the CHECK constraints that named it.
ALTER TABLE questions DROP COLUMN language;
