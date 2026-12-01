-- The programming language of an assignment (SRS 2.6, lecturer request of 1 Dec 2026).
--
-- A lecturer picks it when creating the assignment, and a student can only submit a file in that language.
-- Every assignment that exists before this migration is Python, which is also the default, so nothing in
-- the running system changes. The names are the ones in scheduler/internal/language and
-- grader/harness/languages.py; a new language is a new migration that widens this CHECK.
--
-- Code rules (FR-07, migration 000005) read Python syntax only, so they stay empty for the other languages;
-- the API enforces that, not SQL.

ALTER TABLE assignments
	ADD COLUMN language text NOT NULL DEFAULT 'python',
	ADD CONSTRAINT assignments_language_check CHECK (language IN ('python', 'javascript'));
