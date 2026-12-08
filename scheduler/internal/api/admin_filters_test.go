package api

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

func itemMaps(t *testing.T, payload map[string]any) []map[string]any {
	t.Helper()
	items := pageItems(t, payload)
	out := make([]map[string]any, len(items))
	for i, item := range items {
		out[i] = item.(map[string]any)
	}
	return out
}

// The audit log answers "who" (FR-12): each row carries the name and email of the actor, and it can be
// narrowed to one kind of event and to a time range. from is inclusive and to exclusive.
func TestAdminAuditLogsNameTheActorAndFilter(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	const path = "/api/v1/admin/audit-logs"
	if _, err := env.pool.Exec(t.Context(), `DELETE FROM audit_logs`); err != nil {
		t.Fatal(err)
	}
	t0 := time.Date(2026, 12, 1, 3, 0, 0, 0, time.UTC)
	for _, row := range []struct {
		userID int64
		event  string
		at     time.Time
	}{
		{f.student.ID, "SANDBOX_VIOLATION", t0},
		{f.admin.ID, "ROLE_CHANGED", t0.Add(time.Hour)},
		{f.admin.ID, "SETTINGS_CHANGED", t0.Add(2 * time.Hour)},
	} {
		if _, err := env.pool.Exec(t.Context(),
			`INSERT INTO audit_logs (user_id, event_type, created_at) VALUES ($1, $2, $3)`, row.userID, row.event, row.at); err != nil {
			t.Fatal(err)
		}
	}
	get := func(query string) (int, map[string]any) {
		t.Helper()
		response, payload := env.request(t, http.MethodGet, path+query, nil, f.adminAccess)
		return response.StatusCode, payload
	}
	events := func(query string) []string {
		t.Helper()
		status, payload := get(query)
		if status != http.StatusOK {
			t.Fatalf("GET %s = %d, %#v; want 200", query, status, payload)
		}
		var names []string
		for _, entry := range itemMaps(t, payload) {
			names = append(names, stringField(t, entry, "event_type"))
		}
		return names
	}
	same := func(got []string, want ...string) bool { return strings.Join(got, ",") == strings.Join(want, ",") }

	// The actor is named on every row.
	_, payload := get("")
	entries := itemMaps(t, payload)
	if len(entries) != 3 {
		t.Fatalf("unfiltered log = %#v; want 3 rows", entries)
	}
	if stringField(t, entries[0], "actor_name") != f.admin.Name || stringField(t, entries[0], "actor_email") != f.admin.Email {
		t.Fatalf("newest row = %#v; want the actor %q <%s>", entries[0], f.admin.Name, f.admin.Email)
	}
	if stringField(t, entries[2], "actor_name") != f.student.Name || stringField(t, entries[2], "actor_email") != f.student.Email {
		t.Fatalf("oldest row = %#v; want the actor %q <%s>", entries[2], f.student.Name, f.student.Email)
	}

	if got := events("?event_type=ROLE_CHANGED"); !same(got, "ROLE_CHANGED") {
		t.Fatalf("event_type filter = %v; want only ROLE_CHANGED", got)
	}
	if got := events("?event_type=NO_SUCH_EVENT"); len(got) != 0 {
		t.Fatalf("unknown event type = %v; want none", got)
	}
	enc := func(at time.Time) string { return url.QueryEscape(at.Format(time.RFC3339)) }
	if got := events("?from=" + enc(t0.Add(30*time.Minute))); !same(got, "SETTINGS_CHANGED", "ROLE_CHANGED") {
		t.Fatalf("from filter = %v; want the two newer rows", got)
	}
	// from is inclusive, to is exclusive: [t0, t0+1h) holds only the first row.
	if got := events("?from=" + enc(t0) + "&to=" + enc(t0.Add(time.Hour))); !same(got, "SANDBOX_VIOLATION") {
		t.Fatalf("range filter = %v; want only the row at from", got)
	}
	// A time zone other than UTC is the same instant: 10:00+07:00 is 03:00Z.
	if got := events("?from=" + url.QueryEscape("2026-12-01T10:00:00+07:00") + "&to=" + enc(t0.Add(90*time.Minute))); !same(got, "ROLE_CHANGED", "SANDBOX_VIOLATION") {
		t.Fatalf("WIB range = %v; want the rows at 03:00Z and 04:00Z", got)
	}
	// Filters and pages combine: has_next follows the filtered rows.
	status, page := get("?from=" + enc(t0) + "&page_size=2")
	if status != http.StatusOK || page["has_next"] != true || len(itemMaps(t, page)) != 2 {
		t.Fatalf("first page of the filtered log = %d, %#v", status, page)
	}
	if _, last := get("?from=" + enc(t0) + "&page_size=2&page=2"); last["has_next"] != false || len(itemMaps(t, last)) != 1 {
		t.Fatalf("second page of the filtered log = %#v", last)
	}

	for _, query := range []string{
		"?event_type=role_changed", "?event_type=ROLE%20CHANGED", "?event_type=" + strings.Repeat("A", 65),
		"?from=yesterday", "?to=2026-12-01", "?from=" + enc(t0.Add(time.Hour)) + "&to=" + enc(t0),
		"?from=" + enc(t0) + "&to=" + enc(t0),
	} {
		status, payload := get(query)
		if status != http.StatusBadRequest {
			t.Fatalf("GET %s = %d, %#v; want 400", query, status, payload)
		}
		assertError(t, payload, "invalid_filter")
	}
}

// The user list can be searched by a part of the name or email and narrowed to a role. LIKE wildcards in
// the search text are plain characters, and the search is case-insensitive.
func TestAdminUserListSearchesAndFiltersByRole(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	createCourseTestUser(t, env, "Budi 50%", "budi.pct@example.test", auth.RoleStudent)
	createCourseTestUser(t, env, "Budi 50x", "budi.x@example.test", auth.RoleStudent)
	createCourseTestUser(t, env, "Citra", "a_b@example.test", auth.RoleLecturer)
	createCourseTestUser(t, env, "Dewi", "axb@example.test", auth.RoleLecturer)
	createCourseTestUser(t, env, `Back\slash`, "slash@example.test", auth.RoleStudent)

	emails := func(query string) []string {
		t.Helper()
		response, payload := env.request(t, http.MethodGet, "/api/v1/admin/users"+query, nil, f.adminAccess)
		if response.StatusCode != http.StatusOK {
			t.Fatalf("GET users%s = %d, %#v; want 200", query, response.StatusCode, payload)
		}
		var out []string
		for _, user := range itemMaps(t, payload) {
			out = append(out, stringField(t, user, "email"))
		}
		return out
	}
	only := func(got []string, want string) bool { return len(got) == 1 && got[0] == want }

	if got := emails("?q=" + url.QueryEscape("50%")); !only(got, "budi.pct@example.test") {
		t.Fatalf("q=50%% = %v; want only the literal 50%%, not every 50 followed by anything", got)
	}
	if got := emails("?q=" + url.QueryEscape("a_b")); !only(got, "a_b@example.test") {
		t.Fatalf("q=a_b = %v; want only the literal underscore, not axb", got)
	}
	if got := emails("?q=" + url.QueryEscape(`k\s`)); !only(got, "slash@example.test") {
		t.Fatalf(`q=k\s = %v; want only the literal backslash`, got)
	}
	if got := emails("?q=BUDI"); len(got) != 2 {
		t.Fatalf("q=BUDI = %v; want both Budi accounts, case-insensitive", got)
	}
	if got := emails("?q=" + url.QueryEscape("  dewi  ")); !only(got, "axb@example.test") {
		t.Fatalf("q=' dewi ' = %v; want the search text trimmed", got)
	}
	if got := emails("?q=budi.x@"); !only(got, "budi.x@example.test") {
		t.Fatalf("q by email = %v; want budi.x", got)
	}
	if got := emails("?role=LECTURER&q=example.test"); len(got) < 3 {
		t.Fatalf("role=LECTURER = %v; want the lecturers only (the fixture's and the two new ones)", got)
	}
	for _, email := range emails("?role=LECTURER") {
		if strings.HasPrefix(email, "budi") {
			t.Fatalf("role=LECTURER returned the student %s", email)
		}
	}
	if got := emails("?role=ADMIN&q=Budi"); len(got) != 0 {
		t.Fatalf("role=ADMIN&q=Budi = %v; want none", got)
	}
	if got := emails("?q=no-such-person"); len(got) != 0 {
		t.Fatalf("q=no-such-person = %v; want none", got)
	}
	// Without filters nothing changed: every user, ordered by id.
	if got := emails(""); len(got) < 9 {
		t.Fatalf("unfiltered list = %v; want every user", got)
	}
	// A page of a filtered list ends where the filtered rows end.
	response, payload := env.request(t, http.MethodGet, "/api/v1/admin/users?role=STUDENT&q=Budi&page_size=1", nil, f.adminAccess)
	if response.StatusCode != http.StatusOK || payload["has_next"] != true || len(itemMaps(t, payload)) != 1 {
		t.Fatalf("first page of two Budi students = %d, %#v", response.StatusCode, payload)
	}

	for _, query := range []string{"?role=student", "?role=OWNER", "?q=" + strings.Repeat("a", 101)} {
		response, payload := env.request(t, http.MethodGet, "/api/v1/admin/users"+query, nil, f.adminAccess)
		if response.StatusCode != http.StatusBadRequest {
			t.Fatalf("GET users%s = %d, %#v; want 400", query, response.StatusCode, payload)
		}
		assertError(t, payload, "invalid_filter")
	}
}
