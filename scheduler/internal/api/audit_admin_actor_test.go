package api

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

// An administrator may do everything a lecturer does to a course (SRS FR-02, FR-03, FR-11, FR-17, FR-18
// say "dosen/admin"), and each of those changes must leave an audit row that names the administrator, not
// the lecturer who owns the course (FR-12). The test has the administrator make every kind of change on a
// course the lecturer owns, and on one the administrator creates for the lecturer, then checks that every
// row written since is theirs and that no kind of change went unlogged.
func TestAdministratorActionsAreAuditedWithTheAdministratorAsActor(t *testing.T) {
	f := newYAMLFixture(t)
	env := f.env
	admin := f.adminAccess
	var adminID int64
	if err := env.pool.QueryRow(t.Context(), `SELECT id FROM users WHERE email = 'admin@example.test'`).Scan(&adminID); err != nil {
		t.Fatal(err)
	}
	ani, _ := createCourseTestUser(t, env, "Ani", "ani@example.test", auth.RoleStudent)
	ben, _ := createCourseTestUser(t, env, "Ben", "ben@example.test", auth.RoleStudent)
	before := len(auditRows(t, env))

	do := func(label, method, path string, body any, want int) map[string]any {
		t.Helper()
		response, payload := env.request(t, method, path, body, admin)
		if response.StatusCode != want {
			t.Fatalf("%s = %d, %#v; want %d", label, response.StatusCode, payload, want)
		}
		return payload
	}
	limit := map[string]int{
		"cpu_time_ms": 3000, "memory_mb": 128, "max_processes": 8,
		"timeout_s": 6, "max_output_bytes": 1 << 20, "tmpfs_size_mb": 32,
	}

	// On a course the administrator creates for the lecturer.
	course := do("admin creates a course", http.MethodPost, "/api/v1/courses", map[string]string{
		"name": "Admin Course", "code": "AD101", "term": "2026", "lecturer_email": "lecturer@example.test",
	}, http.StatusCreated)
	adminCourse := fmt.Sprintf("/api/v1/courses/%d", int64Field(t, course, "id"))
	created := do("admin creates an assignment", http.MethodPost, adminCourse+"/assignments", map[string]any{
		"title": "Admin assignment", "description": "",
		"deadline_at": "2099-10-20T12:00:00Z", "late_until_at": "2099-10-21T12:00:00Z",
		"resource_limit": limit,
	}, http.StatusCreated)
	newAssignmentPath := fmt.Sprintf("/api/v1/assignments/%d", int64Field(t, created, "id"))

	// On the course and assignment the lecturer owns.
	do("admin updates the assignment", http.MethodPut, f.assignmentPath, map[string]any{
		"title": "Renamed by admin", "description": "",
		"deadline_at": "2099-10-20T12:00:00Z", "late_until_at": "2099-10-21T12:00:00Z",
	}, http.StatusOK)
	question := do("admin adds a question", http.MethodPost, f.assignmentPath+"/questions", questionBody(nil), http.StatusCreated)
	questionPath := fmt.Sprintf("/api/v1/questions/%d", int64Field(t, question, "id"))
	do("admin updates the question", http.MethodPut, questionPath, questionBody(map[string]any{"title": "Renamed"}), http.StatusOK)
	do("admin changes the question's limits", http.MethodPut, questionPath+"/resource-limit", limit, http.StatusOK)
	do("admin adds a test case", http.MethodPost, questionPath+"/testcases", map[string]any{
		"external_id": "tc_01", "input": "1\n", "expected_output": "1\n",
		"weight": 1, "is_hidden": false, "match_mode": "EXACT",
	}, http.StatusCreated)
	document := "schema_version: 1\ntest_cases:\n  - external_id: tc_02\n    input: 2\n    expected_output: 2\n" +
		"    weight: 1\n    match_mode: EXACT\n    is_hidden: false\n"
	if status, body := f.importYAML(t, questionPath, document, admin); status != http.StatusOK {
		t.Fatalf("admin imports test cases = %d, %#v", status, body)
	}
	do("admin enrolls a student", http.MethodPost, f.coursePath+"/enrollments", map[string]string{"email": ani.Email}, http.StatusNoContent)
	do("admin removes the enrollment", http.MethodDelete, fmt.Sprintf("%s/enrollments/%d", f.coursePath, ani.ID), nil, http.StatusNoContent)
	if response, payload := importCSV(t, env, f.coursePath+"/enrollments/import", "name,email\nBen,"+ben.Email+"\n", admin); response.StatusCode != http.StatusOK {
		t.Fatalf("admin imports enrollments = %d, %#v", response.StatusCode, payload)
	}
	do("admin deletes the question", http.MethodDelete, questionPath, nil, http.StatusNoContent)
	do("admin deletes the assignment", http.MethodDelete, newAssignmentPath, nil, http.StatusNoContent)

	rows := auditRows(t, env)[before:]
	for _, event := range []string{
		audit.EventCourseCreated, audit.EventAssignmentCreated, audit.EventAssignmentUpdated,
		audit.EventQuestionCreated, audit.EventQuestionUpdated, audit.EventQuestionDeleted,
		audit.EventResourceLimitChanged, audit.EventTestCaseCreated, audit.EventTestCasesImported,
		audit.EventEnrollmentAdded, audit.EventEnrollmentRemoved, audit.EventEnrollmentsImported,
		audit.EventAssignmentDeleted,
	} {
		if countEvents(rows, event) == 0 {
			t.Errorf("the administrator's %s left no audit row", event)
		}
	}
	for _, row := range rows {
		if row.UserID != adminID {
			t.Errorf("%s written by user %d; want the administrator %d", row.Event, row.UserID, adminID)
		}
	}
}
