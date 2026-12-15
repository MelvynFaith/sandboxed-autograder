package api

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

func TestPasswordPolicyAtRegistration(t *testing.T) {
	env := newTestEnvironment(t)
	register := func(name, email, password string) (*http.Response, map[string]any) {
		return env.request(t, http.MethodPost, "/api/v1/auth/register", map[string]string{
			"name": name, "email": email, "password": password,
		}, "")
	}

	for _, tc := range []struct{ password, message string }{
		{"short", "minimal 8 karakter"},
		{"password", "terlalu umum"},
		{"Password123!", "terlalu umum"},
		{"aaaaaaaaaa", "satu karakter"},
		{"ani.wijaya", "nama atau email"},
	} {
		r, p := register("Ani Wijaya", "ani.wijaya@example.test", tc.password)
		if r.StatusCode != http.StatusBadRequest {
			t.Errorf("register with %q = %d, %#v; want 400", tc.password, r.StatusCode, p)
			continue
		}
		assertError(t, p, "weak_password")
		if message := errorMessage(t, p); !strings.Contains(message, tc.message) {
			t.Errorf("message for %q = %q; want it to contain %q", tc.password, message, tc.message)
		}
	}
	if exists, err := env.store.EmailExists(t.Context(), "ani.wijaya@example.test"); err != nil || exists {
		t.Fatalf("a refused registration created an account: %t, %v", exists, err)
	}

	// No rule about mixing character kinds: a plain passphrase is fine.
	if r, p := register("Ani Wijaya", "ani.wijaya@example.test", "correct horse battery staple"); r.StatusCode != http.StatusCreated {
		t.Fatalf("a passphrase = %d, %#v; want 201", r.StatusCode, p)
	}
}

func TestPasswordPolicyAtChange(t *testing.T) {
	env := newTestEnvironment(t)
	env.register(t, "Ani Wijaya", "ani.wijaya@example.test", "a first passphrase")
	access := stringField(t, env.login(t, "ani.wijaya@example.test", "a first passphrase"), "access_token")
	change := func(next string) (*http.Response, map[string]any) {
		return env.request(t, http.MethodPut, "/api/v1/users/me/password",
			map[string]string{"current_password": "a first passphrase", "new_password": next}, access)
	}

	for _, weak := range []string{"short", "password1", "12345678", "Ani.Wijaya"} {
		r, p := change(weak)
		if r.StatusCode != http.StatusBadRequest {
			t.Errorf("change to %q = %d, %#v; want 400", weak, r.StatusCode, p)
			continue
		}
		assertError(t, p, "weak_password")
	}
	// Still the old password: nothing was changed by the refusals.
	env.login(t, "ani.wijaya@example.test", "a first passphrase")
	if r, p := change("a second passphrase"); r.StatusCode != http.StatusNoContent {
		t.Fatalf("a good password = %d, %#v; want 204", r.StatusCode, p)
	}
}

func TestResetUserPassword(t *testing.T) {
	env := newTestEnvironment(t)
	admin, adminAccess := createCourseTestUser(t, env, "Admin", "admin@example.test", auth.RoleAdmin)
	_, lecturerAccess := createCourseTestUser(t, env, "Lecturer", "lecturer@example.test", auth.RoleLecturer)
	env.register(t, "Ani", "ani@example.test", "forgotten passphrase")
	login := env.login(t, "ani@example.test", "forgotten passphrase")
	aniID := int64(login["user"].(map[string]any)["id"].(float64))
	oldRefresh := stringField(t, login, "refresh_token")
	path := func(id int64) string { return "/api/v1/admin/users/" + itoa(id) + "/password-reset" }

	response, payload := env.request(t, http.MethodPost, path(aniID), nil, adminAccess)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("reset = %d, %#v", response.StatusCode, payload)
	}
	if got := response.Header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q; the password must not be cached", got)
	}
	password := stringField(t, payload, "password")
	user := payload["user"].(map[string]any)
	if user["email"] != "ani@example.test" || user["must_change_password"] != true {
		t.Fatalf("reset user = %#v; want Ani flagged", user)
	}

	// The old password and the old sessions are gone; the one-time password logs in and is flagged.
	if r, _ := env.request(t, http.MethodPost, "/api/v1/auth/login", map[string]string{"email": "ani@example.test", "password": "forgotten passphrase"}, ""); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("the old password still logs in: %d", r.StatusCode)
	}
	if r, _ := env.request(t, http.MethodPost, "/api/v1/auth/refresh", map[string]string{"refresh_token": oldRefresh}, ""); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("the old refresh token still works: %d", r.StatusCode)
	}
	again := env.login(t, "ani@example.test", password)
	if again["user"].(map[string]any)["must_change_password"] != true {
		t.Fatalf("login after the reset = %#v; want the flag", again["user"])
	}
	access := stringField(t, again, "access_token")
	if r, p := env.request(t, http.MethodGet, "/api/v1/courses", nil, access); r.StatusCode != http.StatusForbidden {
		t.Fatalf("GET /courses before the change = %d, %#v; want 403", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPut, "/api/v1/users/me/password",
		map[string]string{"current_password": password, "new_password": "my new passphrase"}, access); r.StatusCode != http.StatusNoContent {
		t.Fatalf("the change after a reset = %d, %#v; want 204", r.StatusCode, p)
	}

	// The audit row names the admin and the target, and never the password.
	var actor int64
	var event, detail string
	if err := env.pool.QueryRow(t.Context(), `SELECT user_id, event_type, detail FROM audit_logs WHERE event_type = $1`, auth.EventPasswordReset).Scan(&actor, &event, &detail); err != nil {
		t.Fatalf("audit row: %v", err)
	}
	if actor != admin.ID || !strings.Contains(detail, `"target_user_id":`+itoa(aniID)) || strings.Contains(detail, password) {
		t.Errorf("audit row = actor %d, %s", actor, detail)
	}

	// Only an admin; not oneself; not a missing or malformed id.
	if r, _ := env.request(t, http.MethodPost, path(aniID), nil, lecturerAccess); r.StatusCode != http.StatusForbidden {
		t.Errorf("a lecturer's reset = %d; want 403", r.StatusCode)
	}
	if r, _ := env.request(t, http.MethodPost, path(aniID), nil, ""); r.StatusCode != http.StatusUnauthorized {
		t.Errorf("an anonymous reset = %d; want 401", r.StatusCode)
	}
	if r, p := env.request(t, http.MethodPost, path(admin.ID), nil, adminAccess); r.StatusCode != http.StatusBadRequest {
		t.Errorf("resetting oneself = %d, %#v; want 400", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPost, path(999999), nil, adminAccess); r.StatusCode != http.StatusNotFound {
		t.Errorf("an unknown user = %d, %#v; want 404", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPost, "/api/v1/admin/users/abc/password-reset", nil, adminAccess); r.StatusCode != http.StatusBadRequest {
		t.Errorf("a malformed id = %d, %#v; want 400", r.StatusCode, p)
	}
	var rows int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM audit_logs WHERE event_type = $1`, auth.EventPasswordReset).Scan(&rows); err != nil || rows != 1 {
		t.Fatalf("audit rows = %d, %v; want only the one successful reset", rows, err)
	}
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }
