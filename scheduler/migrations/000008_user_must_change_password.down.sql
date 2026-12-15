-- Reverses 000008_user_must_change_password.up.sql.
--
-- An account still waiting for its owner to replace the one-time password would keep that password for
-- good, because nothing would force the change any more. The one-time password is also the only
-- credential the owner has, so going back cannot simply drop the flag: it stops while any such account
-- exists. Let the owners change their passwords first, or delete those accounts.
DO $$
DECLARE
	n bigint;
BEGIN
	SELECT count(*) INTO n FROM users WHERE must_change_password;
	IF n > 0 THEN
		RAISE EXCEPTION 'cannot drop users.must_change_password: % account(s) still have a one-time password', n
			USING ERRCODE = 'restrict_violation';
	END IF;
END
$$;

ALTER TABLE users DROP COLUMN must_change_password;
