-- Reverses 000009_user_disabled.up.sql.
--
-- Dropping the column would quietly enable every disabled account again, which is the opposite of what
-- an administrator asked for. Going back therefore stops while any account is disabled: enable them
-- first, or accept that they come back.
DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM users WHERE disabled_at IS NOT NULL;
	IF n > 0 THEN
		RAISE EXCEPTION 'cannot drop users.disabled_at: % account(s) are still disabled', n
			USING ERRCODE = 'restrict_violation';
	END IF;
END
$$;

ALTER TABLE users DROP COLUMN disabled_at;
