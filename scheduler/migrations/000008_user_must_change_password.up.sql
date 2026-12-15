-- Accounts that an administrator creates from a CSV file (lecturer request of 1 Dec 2026).
--
-- The administrator hands out a one-time password that only the server and the administrator have seen.
-- must_change_password marks such an account: until its owner chooses their own password, the API
-- refuses everything except reading the profile and changing the password. Changing the password clears
-- the flag. Every account that exists before this migration, and every account that registers itself or
-- is seeded, keeps the default false, so nothing in the running system changes.

ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
