-- Account disabling (admin item of 4 Dec 2026).
--
-- The API has no way to delete a user, and an account that must stop working (a student who left, a
-- lecturer whose password leaked) has so far needed raw SQL. disabled_at is the instant an
-- administrator disabled the account; NULL means active. A disabled account cannot log in, cannot
-- refresh a session and is refused on every authenticated request. Nothing is deleted: its courses,
-- submissions, grades and audit rows stay as they are, and enabling the account again restores access.
-- Every account that exists before this migration stays active.

ALTER TABLE users ADD COLUMN disabled_at timestamptz;
