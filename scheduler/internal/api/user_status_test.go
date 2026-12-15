package api

import (
	"errors"
	"fmt"
	"net/http"
	"sync"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

const disableTestPassword = "correct horse battery staple 42"

func disabledPath(userID int64) string {
	return fmt.Sprintf("/api/v1/admin/users/%d/disabled", userID)
}

func errorCode(t *testing.T, payload map[string]any) string {
	t.Helper()
	object, ok := payload["error"].(map[string]any)
	if !ok {
		t.Fatalf("no error object in %#v", payload)
	}
	code, _ := object["code"].(string)
	return code
}

func auditCount(t *testing.T, env *testEnvironment, event string) int {
	t.Helper()
	var n int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM audit_logs WHERE event_type = $1`, event).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// A disabled account is locked out everywhere, an enabled one comes back, and each change leaves one
// audit row naming the administrator.
func TestDisabledAccountCannotUseTheSystem(t *testing.T) {
	env := newTestEnvironment(t)
	admin, adminAccess := createCourseTestUser(t, env, "Admin", "admin@example.test", auth.RoleAdmin)
	env.register(t, "Ani", "ani@example.test", disableTestPassword)
	session := env.login(t, "ani@example.test", disableTestPassword)
	access, refresh := stringField(t, session, "access_token"), stringField(t, session, "refresh_token")
	aniID := int64Field(t, session["user"].(map[string]any), "id")

	if r, _ := env.request(t, http.MethodGet, "/api/v1/users/me", nil, access); r.StatusCode != http.StatusOK {
		t.Fatalf("profile before disabling = %d", r.StatusCode)
	}

	response, payload := env.request(t, http.MethodPut, disabledPath(aniID), map[string]any{"disabled": true}, adminAccess)
	if response.StatusCode != http.StatusOK || payload["disabled"] != true {
		t.Fatalf("disable = %d, %#v", response.StatusCode, payload)
	}

	// The access token she already holds stops working at once, and so does her refresh token.
	if r, p := env.request(t, http.MethodGet, "/api/v1/users/me", nil, access); r.StatusCode != http.StatusUnauthorized ||
		errorCode(t, p) != "account_disabled" {
		t.Fatalf("profile with an old token = %d, %#v; want 401 account_disabled", r.StatusCode, p)
	}
	if r, _ := env.request(t, http.MethodPost, "/api/v1/auth/refresh", map[string]string{"refresh_token": refresh}, ""); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("refresh of a disabled account = %d; want 401", r.StatusCode)
	}
	// She cannot log in. The right password says why; a wrong one does not reveal that the account exists.
	if r, p := env.request(t, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"email": "ani@example.test", "password": disableTestPassword,
	}, ""); r.StatusCode != http.StatusForbidden || errorCode(t, p) != "account_disabled" {
		t.Fatalf("login of a disabled account = %d, %#v; want 403 account_disabled", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPost, "/api/v1/auth/login", map[string]string{
		"email": "ani@example.test", "password": "a wrong password entirely",
	}, ""); r.StatusCode != http.StatusUnauthorized || errorCode(t, p) != "invalid_credentials" {
		t.Fatalf("wrong password on a disabled account = %d, %#v; want the usual 401", r.StatusCode, p)
	}

	// The administrator's list shows the state.
	_, listed := env.request(t, http.MethodGet, "/api/v1/admin/users?page_size=100", nil, adminAccess)
	found := false
	for _, item := range pageItems(t, listed) {
		user := item.(map[string]any)
		if int64Field(t, user, "id") == aniID {
			found = true
			if user["disabled"] != true {
				t.Errorf("listed user = %#v; want disabled", user)
			}
		}
	}
	if !found {
		t.Fatal("the disabled user is missing from the list")
	}

	// Disabling twice succeeds and writes nothing more.
	if r, _ := env.request(t, http.MethodPut, disabledPath(aniID), map[string]any{"disabled": true}, adminAccess); r.StatusCode != http.StatusOK {
		t.Fatalf("second disable = %d", r.StatusCode)
	}
	if n := auditCount(t, env, auth.EventUserDisabled); n != 1 {
		t.Fatalf("%d USER_DISABLED rows; want 1", n)
	}
	var actor int64
	if err := env.pool.QueryRow(t.Context(), `SELECT user_id FROM audit_logs WHERE event_type = $1`, auth.EventUserDisabled).Scan(&actor); err != nil || actor != admin.ID {
		t.Fatalf("USER_DISABLED written by %d, %v; want the administrator %d", actor, err, admin.ID)
	}

	// Enabling brings her back.
	response, payload = env.request(t, http.MethodPut, disabledPath(aniID), map[string]any{"disabled": false}, adminAccess)
	if response.StatusCode != http.StatusOK || payload["disabled"] != false {
		t.Fatalf("enable = %d, %#v", response.StatusCode, payload)
	}
	env.login(t, "ani@example.test", disableTestPassword)
	if n := auditCount(t, env, auth.EventUserEnabled); n != 1 {
		t.Fatalf("%d USER_ENABLED rows; want 1", n)
	}
}

func TestDisablingAnAccountIsAdminOnlyAndValidated(t *testing.T) {
	env := newTestEnvironment(t)
	_, adminAccess := createCourseTestUser(t, env, "Admin", "admin@example.test", auth.RoleAdmin)
	_, lecturerAccess := createCourseTestUser(t, env, "Lecturer", "lecturer@example.test", auth.RoleLecturer)
	student, _ := createCourseTestUser(t, env, "Student", "student@example.test", auth.RoleStudent)

	body := map[string]any{"disabled": true}
	for name, tc := range map[string]struct {
		path, token string
		body        any
		status      int
	}{
		"lecturer":     {disabledPath(student.ID), lecturerAccess, body, http.StatusForbidden},
		"anonymous":    {disabledPath(student.ID), "", body, http.StatusUnauthorized},
		"unknown user": {disabledPath(987654), adminAccess, body, http.StatusNotFound},
		"bad id":       {"/api/v1/admin/users/abc/disabled", adminAccess, body, http.StatusBadRequest},
		"missing flag": {disabledPath(student.ID), adminAccess, map[string]any{}, http.StatusBadRequest},
	} {
		if r, p := env.request(t, http.MethodPut, tc.path, tc.body, tc.token); r.StatusCode != tc.status {
			t.Errorf("%s: status %d, %#v; want %d", name, r.StatusCode, p, tc.status)
		}
	}
	if n := auditCount(t, env, auth.EventUserDisabled); n != 0 {
		t.Fatalf("refused requests wrote %d audit rows", n)
	}
}

// An administrator cannot lock themselves out, and the last active administrator is protected even when
// two administrators try to disable each other at the same moment.
func TestAdministratorsCannotLockEveryoneOut(t *testing.T) {
	env := newTestEnvironment(t)
	first, firstAccess := createCourseTestUser(t, env, "First", "first@example.test", auth.RoleAdmin)
	second, secondAccess := createCourseTestUser(t, env, "Second", "second@example.test", auth.RoleAdmin)

	if r, p := env.request(t, http.MethodPut, disabledPath(first.ID), map[string]any{"disabled": true}, firstAccess); r.StatusCode != http.StatusConflict ||
		errorCode(t, p) != "cannot_disable_self" {
		t.Fatalf("self disable = %d, %#v; want 409 cannot_disable_self", r.StatusCode, p)
	}

	// Both try at once: whatever the interleaving, one administrator stays active.
	var wg sync.WaitGroup
	for _, c := range []struct {
		target int64
		token  string
	}{{second.ID, firstAccess}, {first.ID, secondAccess}} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			env.request(t, http.MethodPut, disabledPath(c.target), map[string]any{"disabled": true}, c.token)
		}()
	}
	wg.Wait()
	var active int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL`).Scan(&active); err != nil {
		t.Fatal(err)
	}
	if active != 1 {
		t.Fatalf("%d active administrators after the race; want exactly 1", active)
	}

	// Whoever is left cannot be disabled by anyone, even by a caller that is not active itself.
	var lastID int64
	if err := env.pool.QueryRow(t.Context(), `SELECT id FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL`).Scan(&lastID); err != nil {
		t.Fatal(err)
	}
	if _, err := env.store.SetDisabled(t.Context(), 0, lastID, true); !errors.Is(err, auth.ErrLastAdmin) {
		t.Fatalf("disable the last active administrator = %v; want ErrLastAdmin", err)
	}
}
