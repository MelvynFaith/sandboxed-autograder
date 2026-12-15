package api

import (
	"fmt"
	"net/http"
	"sync"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

func rolePath(userID int64) string {
	return fmt.Sprintf("/api/v1/admin/users/%d/role", userID)
}

func activeAdmins(t *testing.T, env *testEnvironment) int {
	t.Helper()
	var n int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// The last active administrator cannot be demoted, not even by themselves, because nobody would be left
// to appoint administrators or enable accounts again. A refused change writes nothing.
func TestLastActiveAdministratorCannotBeDemoted(t *testing.T) {
	env := newTestEnvironment(t)
	first, firstAccess := createCourseTestUser(t, env, "First", "first@example.test", auth.RoleAdmin)

	demote := map[string]any{"role": auth.RoleLecturer}
	if r, p := env.request(t, http.MethodPut, rolePath(first.ID), demote, firstAccess); r.StatusCode != http.StatusConflict ||
		errorCode(t, p) != "last_admin" {
		t.Fatalf("the only administrator demotes themselves = %d, %#v; want 409 last_admin", r.StatusCode, p)
	}
	if n := auditCount(t, env, "ROLE_CHANGED"); n != 0 {
		t.Fatalf("refused demotion wrote %d audit rows", n)
	}
	if n := activeAdmins(t, env); n != 1 {
		t.Fatalf("%d active administrators after a refused demotion; want 1", n)
	}

	// A second administrator makes the demotion possible, for the first and then no longer for the second.
	second, secondAccess := createCourseTestUser(t, env, "Second", "second@example.test", auth.RoleAdmin)
	if r, p := env.request(t, http.MethodPut, rolePath(first.ID), demote, secondAccess); r.StatusCode != http.StatusOK ||
		p["role"] != auth.RoleLecturer {
		t.Fatalf("demote with another administrator active = %d, %#v; want 200", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPut, rolePath(second.ID), demote, secondAccess); r.StatusCode != http.StatusConflict ||
		errorCode(t, p) != "last_admin" {
		t.Fatalf("the remaining administrator demotes themselves = %d, %#v; want 409 last_admin", r.StatusCode, p)
	}
	// Keeping the role (or promoting) is never refused.
	if r, p := env.request(t, http.MethodPut, rolePath(second.ID), map[string]any{"role": auth.RoleAdmin}, secondAccess); r.StatusCode != http.StatusOK {
		t.Fatalf("an administrator keeps the role = %d, %#v; want 200", r.StatusCode, p)
	}
	if n := auditCount(t, env, "ROLE_CHANGED"); n != 2 {
		t.Fatalf("%d ROLE_CHANGED rows; want 2 (the demotion and the unchanged role)", n)
	}
}

// A disabled administrator does not count as someone who can still appoint administrators: the last
// active one stays protected, and demoting the disabled one is allowed.
func TestDisabledAdministratorDoesNotCountAsActive(t *testing.T) {
	env := newTestEnvironment(t)
	active, activeAccess := createCourseTestUser(t, env, "Active", "active@example.test", auth.RoleAdmin)
	sleeper, _ := createCourseTestUser(t, env, "Sleeper", "sleeper@example.test", auth.RoleAdmin)
	if _, err := env.store.SetDisabled(t.Context(), active.ID, sleeper.ID, true); err != nil {
		t.Fatal(err)
	}

	if r, p := env.request(t, http.MethodPut, rolePath(active.ID), map[string]any{"role": auth.RoleStudent}, activeAccess); r.StatusCode != http.StatusConflict ||
		errorCode(t, p) != "last_admin" {
		t.Fatalf("demote the only active administrator = %d, %#v; want 409 last_admin", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPut, rolePath(sleeper.ID), map[string]any{"role": auth.RoleStudent}, activeAccess); r.StatusCode != http.StatusOK {
		t.Fatalf("demote a disabled administrator = %d, %#v; want 200", r.StatusCode, p)
	}
	if n := activeAdmins(t, env); n != 1 {
		t.Fatalf("%d active administrators; want 1", n)
	}
}

// Two administrators demoting each other at the same moment cannot both succeed.
func TestAdministratorsCannotDemoteEachOtherAtOnce(t *testing.T) {
	env := newTestEnvironment(t)
	first, firstAccess := createCourseTestUser(t, env, "First", "first@example.test", auth.RoleAdmin)
	second, secondAccess := createCourseTestUser(t, env, "Second", "second@example.test", auth.RoleAdmin)

	var wg sync.WaitGroup
	for _, c := range []struct {
		target int64
		token  string
	}{{second.ID, firstAccess}, {first.ID, secondAccess}} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			env.request(t, http.MethodPut, rolePath(c.target), map[string]any{"role": auth.RoleLecturer}, c.token)
		}()
	}
	wg.Wait()
	if n := activeAdmins(t, env); n != 1 {
		t.Fatalf("%d active administrators after the race; want exactly 1", n)
	}
}
