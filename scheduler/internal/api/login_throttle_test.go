package api

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

func TestLoginIsThrottledAfterRepeatedFailures(t *testing.T) {
	env := newTestEnvironment(t)
	_ = env.register(t, "Student", "student@example.test", "student-passphrase")
	try := func(email, password string) (*http.Response, map[string]any) {
		return env.request(t, http.MethodPost, "/api/v1/auth/login", map[string]string{"email": email, "password": password}, "")
	}

	// An address without an account is treated the same, so the answer does not reveal which exist.
	for _, email := range []string{"student@example.test", "nobody@example.test"} {
		for i := range auth.MaxLoginFailures {
			if response, payload := try(email, "wrong"); response.StatusCode != http.StatusUnauthorized {
				t.Fatalf("%s, failure %d = %d, %#v; want 401", email, i+1, response.StatusCode, payload)
			}
		}
		response, payload := try(" "+email+" ", "student-passphrase")
		if response.StatusCode != http.StatusTooManyRequests {
			t.Fatalf("%s after the limit = %d, %#v; want 429", email, response.StatusCode, payload)
		}
		assertError(t, payload, "too_many_login_attempts")
		if wait, err := strconv.Atoi(response.Header.Get("Retry-After")); err != nil || wait < 1 || wait > 900 {
			t.Fatalf("Retry-After = %q; want 1 to 900 seconds", response.Header.Get("Retry-After"))
		}
	}
}

func TestClientAddressTrustsTheProxyOnly(t *testing.T) {
	for _, tc := range []struct{ name, remote, header, want string }{
		{"from Nginx on this host", "127.0.0.1:5000", "203.0.113.7", "203.0.113.7"},
		{"from Nginx over IPv6", "[::1]:5000", "2001:db8::1", "2001:db8::1"},
		{"without the header", "127.0.0.1:5000", "", "127.0.0.1"},
		{"a header that is not an address", "127.0.0.1:5000", "x", "127.0.0.1"},
		{"a direct client cannot choose its address", "203.0.113.9:5000", "203.0.113.7", "203.0.113.9"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodPost, "/", nil)
			r.RemoteAddr = tc.remote
			r.Header.Set("X-Real-IP", tc.header)
			if got := clientAddress(r); got != tc.want {
				t.Fatalf("clientAddress = %q; want %q", got, tc.want)
			}
		})
	}
}

// A login that was checked against the old password must not start a session after the password was
// changed or the account disabled: both have already revoked the sessions they know of.
func TestStartSessionNeedsTheVerifiedPassword(t *testing.T) {
	env := newTestEnvironment(t)
	ctx := t.Context()
	user, err := env.store.CreateUser(ctx, "Race", "race@example.test", "old-hash", auth.RoleStudent)
	if err != nil {
		t.Fatal(err)
	}
	expires := time.Now().Add(time.Hour)
	if err := env.store.StartSession(ctx, user.ID, "old-hash", "token-1", expires); err != nil {
		t.Fatalf("start session with the current password: %v", err)
	}
	if err := env.store.ChangePassword(ctx, user.ID, "new-hash"); err != nil {
		t.Fatal(err)
	}
	if err := env.store.StartSession(ctx, user.ID, "old-hash", "token-2", expires); !errors.Is(err, auth.ErrInvalidLogin) {
		t.Fatalf("start session with the old password = %v; want ErrInvalidLogin", err)
	}
	if _, err := env.pool.Exec(ctx, `UPDATE users SET disabled_at = now() WHERE id = $1`, user.ID); err != nil {
		t.Fatal(err)
	}
	if err := env.store.StartSession(ctx, user.ID, "new-hash", "token-3", expires); !errors.Is(err, auth.ErrInvalidLogin) {
		t.Fatalf("start session on a disabled account = %v; want ErrInvalidLogin", err)
	}
	var live int
	if err := env.pool.QueryRow(ctx, `SELECT count(*) FROM refresh_tokens WHERE revoked_at IS NULL`).Scan(&live); err != nil || live != 0 {
		t.Fatalf("%d live refresh tokens, %v; want 0", live, err)
	}
}

func TestDeleteExpiredRefreshTokens(t *testing.T) {
	env := newTestEnvironment(t)
	ctx := t.Context()
	user, err := env.store.CreateUser(ctx, "User", "user@example.test", "hash", auth.RoleStudent)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	for hash, expires := range map[string]time.Time{"expired": now.Add(-time.Minute), "live": now.Add(time.Hour)} {
		if _, err := env.pool.Exec(ctx, `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
			user.ID, hash, expires); err != nil {
			t.Fatal(err)
		}
	}
	if n, err := env.store.DeleteExpiredRefreshTokens(ctx, now); err != nil || n != 1 {
		t.Fatalf("deleted %d, %v; want 1", n, err)
	}
	var left string
	if err := env.pool.QueryRow(ctx, `SELECT token_hash FROM refresh_tokens`).Scan(&left); err != nil || left != "live" {
		t.Fatalf("left %q, %v; want the live token", left, err)
	}
}
