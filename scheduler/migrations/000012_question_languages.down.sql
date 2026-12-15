-- Back to one language per question. The down migration refuses while a question lists more than one
-- language: keeping only the first would silently remove the others and the submissions made in them.

DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM questions WHERE cardinality(languages) > 1;
	IF n > 0 THEN
		RAISE EXCEPTION 'cannot drop question languages: % question(s) allow more than one language', n;
	END IF;
END
$$;

ALTER TABLE questions ADD COLUMN language text;
UPDATE questions SET language = languages[1];
ALTER TABLE questions
	ALTER COLUMN language SET NOT NULL,
	ALTER COLUMN language SET DEFAULT 'python',
	ADD CONSTRAINT questions_language_check CHECK (language IN ('python', 'javascript', 'typescript')),
	ADD CONSTRAINT questions_check CHECK (
		language = 'python' OR (cardinality(forbidden_constructs) = 0 AND cardinality(forbidden_names) = 0)
	);
ALTER TABLE questions DROP CONSTRAINT questions_code_rules_python_only,
	DROP CONSTRAINT questions_languages_check,
	DROP COLUMN languages;

ALTER TABLE submissions DROP CONSTRAINT submissions_language_check, DROP COLUMN language;
