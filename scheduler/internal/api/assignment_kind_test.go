package api

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
)

// kindBody is a valid request to create an assignment, with the given fields merged in.
func kindBody(title string, extra map[string]any) map[string]any {
	body := map[string]any{
		"title": title, "description": "Latihan.",
		"resource_limit": map[string]int{
			"cpu_time_ms": 1000, "memory_mb": 64, "max_processes": 5,
			"timeout_s": 5, "max_output_bytes": 1 << 20, "tmpfs_size_mb": 32,
		},
	}
	for key, value := range extra {
		body[key] = value
	}
	return body
}

func TestAssignmentKindsAreValidated(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	const t0, t1 = "2099-01-01T00:00:00Z", "2099-01-02T00:00:00Z"

	for name, tc := range map[string]struct {
		extra map[string]any
		want  int
	}{
		"graded by default":                 {map[string]any{"deadline_at": t0, "late_until_at": t1}, http.StatusCreated},
		"graded without a deadline":         {map[string]any{"kind": "GRADED"}, http.StatusBadRequest},
		"graded with an empty deadline":     {map[string]any{"kind": "GRADED", "deadline_at": "", "late_until_at": ""}, http.StatusBadRequest},
		"practice without a deadline":       {map[string]any{"kind": "PRACTICE"}, http.StatusCreated},
		"practice with deadlines":           {map[string]any{"kind": "PRACTICE", "deadline_at": t0, "late_until_at": t1}, http.StatusCreated},
		"practice with only a deadline":     {map[string]any{"kind": "PRACTICE", "deadline_at": t0}, http.StatusBadRequest},
		"practice with an attempt limit":    {map[string]any{"kind": "PRACTICE", "max_attempts": 3}, http.StatusBadRequest},
		"pretest with a limit":              {map[string]any{"kind": "PRETEST", "max_attempts": 2}, http.StatusCreated},
		"pretest without a limit":           {map[string]any{"kind": "PRETEST"}, http.StatusBadRequest},
		"pretest with a limit of zero":      {map[string]any{"kind": "PRETEST", "max_attempts": 0}, http.StatusBadRequest},
		"pretest with a limit over maximum": {map[string]any{"kind": "PRETEST", "max_attempts": 1001}, http.StatusBadRequest},
		"graded with an attempt limit":      {map[string]any{"deadline_at": t0, "late_until_at": t1, "max_attempts": 2}, http.StatusBadRequest},
		"unknown kind":                      {map[string]any{"kind": "EXAM", "deadline_at": t0, "late_until_at": t1}, http.StatusBadRequest},
		"late period before the deadline":   {map[string]any{"kind": "PRACTICE", "deadline_at": t1, "late_until_at": t0}, http.StatusBadRequest},
	} {
		response, payload := env.request(t, http.MethodPost, f.coursePath+"/assignments", kindBody(name, tc.extra), f.lecturerAccess)
		if response.StatusCode != tc.want {
			t.Errorf("%s: status %d, %#v; want %d", name, response.StatusCode, payload, tc.want)
			continue
		}
		if tc.want == http.StatusBadRequest {
			assertError(t, payload, "invalid_assignment")
		}
	}
}

func TestAssignmentKindIsReadAndUpdated(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)

	// The fixture's assignment is graded and says so.
	_, graded := env.request(t, http.MethodGet, f.assignmentPath(), nil, f.studentAccess)
	if graded["kind"] != "GRADED" || graded["max_attempts"] != nil || graded["deadline_at"] == nil {
		t.Fatalf("graded assignment = %#v", graded)
	}

	response, practice := env.request(t, http.MethodPost, f.coursePath+"/assignments",
		kindBody("Latihan 1", map[string]any{"kind": "PRACTICE"}), f.lecturerAccess)
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("create practice = %d, %#v", response.StatusCode, practice)
	}
	if practice["kind"] != "PRACTICE" || practice["deadline_at"] != nil || practice["late_until_at"] != nil || practice["max_attempts"] != nil {
		t.Fatalf("practice assignment = %#v; want PRACTICE with no deadlines", practice)
	}
	path := fmt.Sprintf("/api/v1/assignments/%d", int64Field(t, practice, "id"))

	// A student sees the kind, and the assignment is in the list with null deadlines.
	_, seen := env.request(t, http.MethodGet, path, nil, f.studentAccess)
	if seen["kind"] != "PRACTICE" || seen["deadline_at"] != nil {
		t.Fatalf("student view = %#v", seen)
	}
	_, listed := env.request(t, http.MethodGet, "/api/v1/assignments?page_size=100", nil, f.studentAccess)
	if len(pageItems(t, listed)) != 2 {
		t.Fatalf("student list = %#v; want both assignments", listed)
	}

	// An update without "kind" keeps the kind and the attempt limit.
	if r, p := env.request(t, http.MethodPut, path, map[string]any{"title": "Latihan 1b", "description": "x"}, f.lecturerAccess); r.StatusCode != http.StatusOK ||
		p["kind"] != "PRACTICE" || p["title"] != "Latihan 1b" || p["deadline_at"] != nil {
		t.Fatalf("update keeping the kind = %d, %#v", r.StatusCode, p)
	}
	// Turning it into a pre-test needs the limit; with the limit it works and the audit row names the kind.
	if r, p := env.request(t, http.MethodPut, path, map[string]any{"title": "Pretest", "description": "x", "kind": "PRETEST"}, f.lecturerAccess); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("pretest without a limit = %d, %#v; want 400", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPut, path, map[string]any{"title": "Pretest", "description": "x", "kind": "PRETEST", "max_attempts": 2}, f.lecturerAccess); r.StatusCode != http.StatusOK ||
		p["kind"] != "PRETEST" || p["max_attempts"] != float64(2) {
		t.Fatalf("pretest with a limit = %d, %#v", r.StatusCode, p)
	}
	// An update without "kind" now keeps the pre-test and its limit instead of failing the rule.
	if r, p := env.request(t, http.MethodPut, path, map[string]any{"title": "Pretest 2", "description": "x"}, f.lecturerAccess); r.StatusCode != http.StatusOK ||
		p["kind"] != "PRETEST" || p["max_attempts"] != float64(2) {
		t.Fatalf("update keeping a pretest = %d, %#v", r.StatusCode, p)
	}
	// Back to graded needs deadlines, and drops the limit.
	if r, p := env.request(t, http.MethodPut, path, map[string]any{"title": "G", "description": "x", "kind": "GRADED"}, f.lecturerAccess); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("graded without deadlines = %d, %#v; want 400", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPut, path, map[string]any{
		"title": "G", "description": "x", "kind": "GRADED", "deadline_at": "2099-01-01T00:00:00Z", "late_until_at": "2099-01-02T00:00:00Z",
	}, f.lecturerAccess); r.StatusCode != http.StatusOK || p["kind"] != "GRADED" || p["max_attempts"] != nil {
		t.Fatalf("back to graded = %d, %#v", r.StatusCode, p)
	}

	rows := auditRows(t, env)
	if d := lastEvent(t, rows, audit.EventAssignmentUpdated).detail(t); d["kind"] != "GRADED" {
		t.Fatalf("update audit detail = %#v; want the kind", d)
	}
	if d := lastEvent(t, rows, audit.EventAssignmentCreated).detail(t); d["kind"] != "PRACTICE" {
		t.Fatalf("create audit detail = %#v; want the kind", d)
	}
}

// A practice assignment takes any number of attempts and never closes, a pre-test stops at its own limit,
// and a graded assignment keeps the administrator's quota.
func TestAttemptRulesFollowTheKind(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	if _, err := env.pool.Exec(t.Context(), `
		UPDATE settings SET max_active_submissions = 0, min_submission_interval_s = 0,
			max_submissions_per_assignment = 2 WHERE id = 1
	`); err != nil {
		t.Fatal(err)
	}
	create := func(extra map[string]any) int64 {
		t.Helper()
		r, p := env.request(t, http.MethodPost, f.coursePath+"/assignments", kindBody("a", extra), f.lecturerAccess)
		if r.StatusCode != http.StatusCreated {
			t.Fatalf("create %v = %d, %#v", extra, r.StatusCode, p)
		}
		return int64Field(t, p, "id")
	}
	attempts := func(assignmentID int64, n int) (accepted int, last int) {
		t.Helper()
		for i := 0; i < n; i++ {
			r, _ := env.upload(t, assignmentID, "solution.py", []byte("print(1)"), f.studentAccess)
			last = r.StatusCode
			if r.StatusCode == http.StatusAccepted {
				accepted++
			}
		}
		return accepted, last
	}

	practice := create(map[string]any{"kind": "PRACTICE"})
	if accepted, last := attempts(practice, 5); accepted != 5 || last != http.StatusAccepted {
		t.Fatalf("practice accepted %d of 5 (last %d); want all", accepted, last)
	}
	var late int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM submissions WHERE assignment_id = $1 AND is_late`, practice).Scan(&late); err != nil || late != 0 {
		t.Fatalf("%d practice submissions are late, %v; want none", late, err)
	}

	pretest := create(map[string]any{"kind": "PRETEST", "max_attempts": 3})
	if accepted, last := attempts(pretest, 5); accepted != 3 || last != http.StatusTooManyRequests {
		t.Fatalf("pretest accepted %d of 5 (last %d); want 3 then 429", accepted, last)
	}
	// The lecturer's limit holds even where the administrator switched the quota off.
	if _, err := env.pool.Exec(t.Context(), `UPDATE settings SET max_submissions_per_assignment = 0 WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	if r, _ := env.upload(t, pretest, "solution.py", []byte("print(1)"), f.studentAccess); r.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("pretest over its limit with the quota off = %d; want 429", r.StatusCode)
	}
	if _, err := env.pool.Exec(t.Context(), `UPDATE settings SET max_submissions_per_assignment = 2 WHERE id = 1`); err != nil {
		t.Fatal(err)
	}

	graded := create(map[string]any{
		"deadline_at": time.Now().Add(time.Hour).UTC().Format(time.RFC3339), "late_until_at": time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339),
	})
	if accepted, last := attempts(graded, 4); accepted != 2 || last != http.StatusTooManyRequests {
		t.Fatalf("graded accepted %d of 4 (last %d); want the quota of 2 then 429", accepted, last)
	}
}
