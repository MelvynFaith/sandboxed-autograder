package main

import (
	"bytes"
	"context"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/seed"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/testdb"
)

const oldPassword = "the administrator forgot this"

var oneTimePassword = regexp.MustCompile(`\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b`)

func seedAdminAccount(t *testing.T, pool *pgxpool.Pool) int64 {
	t.Helper()
	id, err := seed.FirstAdmin(context.Background(), pool, "Admin", "admin@example.test", oldPassword)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func TestRecoverPassword(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	id := seedAdminAccount(t, pool)
	if _, err := pool.Exec(ctx, `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
		id, "session-hash", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	var out bytes.Buffer
	// The address is matched the way login matches it: trimmed and in lower case.
	if err := recoverPassword(ctx, pool, "  Admin@Example.TEST ", &out); err != nil {
		t.Fatal(err)
	}
	password := oneTimePassword.FindString(out.String())
	if password == "" {
		t.Fatalf("no one-time password in the output: %q", out.String())
	}

	var hash string
	var mustChange bool
	if err := pool.QueryRow(ctx, `SELECT password_hash, must_change_password FROM users WHERE id = $1`, id).Scan(&hash, &mustChange); err != nil {
		t.Fatal(err)
	}
	if ok, err := auth.VerifyPassword(hash, password); err != nil || !ok {
		t.Fatalf("the printed password does not verify: %v, %v", ok, err)
	}
	if ok, _ := auth.VerifyPassword(hash, oldPassword); ok {
		t.Error("the old password still works")
	}
	if !mustChange {
		t.Error("the account is not flagged to choose its own password")
	}

	// A session someone may hold ends.
	var live int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL`, id).Scan(&live); err != nil || live != 0 {
		t.Errorf("%d live refresh tokens after the reset, %v; want 0", live, err)
	}

	// One audit row, with the account as actor and target, and never the password.
	rows, err := pool.Query(ctx, `SELECT user_id, detail FROM audit_logs WHERE event_type = $1`, auth.EventPasswordReset)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	n := 0
	for rows.Next() {
		var actor int64
		var detail string
		if err := rows.Scan(&actor, &detail); err != nil {
			t.Fatal(err)
		}
		n++
		if actor != id || !strings.Contains(detail, `"target_user_id"`) {
			t.Errorf("audit row actor %d detail %s; want actor %d and a target", actor, detail, id)
		}
		if strings.Contains(detail, password) {
			t.Error("the audit detail holds the password")
		}
	}
	if n != 1 {
		t.Errorf("%d PASSWORD_RESET rows; want 1", n)
	}
}

func TestRecoverPasswordUnknownAddress(t *testing.T) {
	pool := testdb.Pool(t)
	seedAdminAccount(t, pool)

	var out bytes.Buffer
	err := recoverPassword(context.Background(), pool, "nobody@example.test", &out)
	if err == nil || !strings.Contains(err.Error(), "no account uses") {
		t.Fatalf("unknown address = %v; want 'no account uses ...'", err)
	}
	if out.Len() != 0 {
		t.Errorf("printed %q for an unknown address", out.String())
	}
	var rows int
	if err := pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_logs WHERE event_type = $1`, auth.EventPasswordReset).Scan(&rows); err != nil || rows != 0 {
		t.Errorf("%d audit rows after a failed reset, %v; want 0", rows, err)
	}
}

func TestResetPasswordArguments(t *testing.T) {
	withURL := func(k string) string {
		if k == "DATABASE_URL" {
			return "postgres://u@localhost/db"
		}
		return ""
	}
	none := func(string) string { return "" }
	for name, tc := range map[string]struct {
		args   []string
		getenv func(string) string
	}{
		"no flag":        {nil, withURL},
		"blank address":  {[]string{"--email", "  "}, withURL},
		"extra argument": {[]string{"--email", "a@b.test", "extra"}, withURL},
		"unknown flag":   {[]string{"--password", "x"}, withURL},
		"no database":    {[]string{"--email", "a@b.test"}, none},
	} {
		var out bytes.Buffer
		err := resetPassword(tc.args, tc.getenv, &out)
		if err == nil || err.Error() != resetPasswordUsage {
			t.Errorf("%s: error %v; want the usage line", name, err)
		}
		if out.Len() != 0 {
			t.Errorf("%s: printed %q", name, out.String())
		}
	}
}
