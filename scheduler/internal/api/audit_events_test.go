package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

// auditRows reads every audit row, oldest first, straight from the table.
func auditRows(t *testing.T, env *testEnvironment) []auditRow {
	t.Helper()
	rows, err := env.pool.Query(t.Context(), `
		SELECT user_id, submission_id, event_type, detail FROM audit_logs ORDER BY id`)
	if err != nil {
		t.Fatalf("read audit log: %v", err)
	}
	defer rows.Close()
	var result []auditRow
	for rows.Next() {
		var row auditRow
		if err := rows.Scan(&row.UserID, &row.SubmissionID, &row.Event, &row.Detail); err != nil {
			t.Fatalf("scan audit row: %v", err)
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return result
}

type auditRow struct {
	UserID       int64
	SubmissionID *int64
	Event        string
	Detail       string
}

func countEvents(rows []auditRow, event string) int {
	n := 0
	for _, row := range rows {
		if row.Event == event {
			n++
		}
	}
	return n
}

// lastEvent returns the newest row of the given event, failing the test if there is none.
func lastEvent(t *testing.T, rows []auditRow, event string) auditRow {
	t.Helper()
	for i := len(rows) - 1; i >= 0; i-- {
		if rows[i].Event == event {
			return rows[i]
		}
	}
	t.Fatalf("no %s row in the audit log: %+v", event, rows)
	return auditRow{}
}

func (r auditRow) detail(t *testing.T) map[string]any {
	t.Helper()
	var detail map[string]any
	if err := json.Unmarshal([]byte(r.Detail), &detail); err != nil {
		t.Fatalf("audit detail %q is not a JSON object: %v", r.Detail, err)
	}
	return detail
}

// Every change a lecturer or an administrator makes to a course, an assignment or a test case leaves
// a row that names who did it (FR-12). The test drives the whole workflow through the API.
func TestCourseAndAssignmentChangesAreAudited(t *testing.T) {
	env := newTestEnvironment(t)
	f := newRegradeFixture(t, env)

	// The fixture made a course and an assignment as the lecturer.
	rows := auditRows(t, env)
	if got := lastEvent(t, rows, audit.EventCourseCreated); got.UserID != f.lecturer.ID {
		t.Fatalf("course created by user %d in the log; want the lecturer %d", got.UserID, f.lecturer.ID)
	}
	created := lastEvent(t, rows, audit.EventAssignmentCreated)
	if created.UserID != f.lecturer.ID || created.detail(t)["assignment_id"] != float64(f.assignmentID) {
		t.Fatalf("assignment created row = %+v; want the lecturer and assignment %d", created, f.assignmentID)
	}

	// A hidden test case: its input and expected output must never reach the log.
	const secretInput, secretOutput = "SECRET-INPUT-7731", "SECRET-OUTPUT-5519"
	response, payload := env.request(t, http.MethodPost, questionOf(t, env, f.assignmentPath())+"/testcases", map[string]any{
		"external_id": "tc_hidden", "input": secretInput, "expected_output": secretOutput,
		"weight": 4, "is_hidden": true, "match_mode": "EXACT",
	}, f.lecturerAccess)
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("create hidden test case = %d, %#v", response.StatusCode, payload)
	}
	testCaseID := int64Field(t, payload, "id")
	testCasePath := fmt.Sprintf("/api/v1/testcases/%d", testCaseID)

	// The administrator edits it, then removes it.
	if r, p := env.request(t, http.MethodPut, testCasePath, map[string]any{
		"external_id": "tc_hidden", "input": secretInput + "x", "expected_output": secretOutput,
		"weight": 6, "is_hidden": true, "match_mode": "EXACT",
	}, f.adminAccess); r.StatusCode != http.StatusOK {
		t.Fatalf("admin update test case = %d, %#v", r.StatusCode, p)
	}
	if r, _ := env.request(t, http.MethodDelete, testCasePath, nil, f.adminAccess); r.StatusCode != http.StatusNoContent {
		t.Fatalf("admin delete test case = %d", r.StatusCode)
	}

	// Limits, assignment details, enrollment and regrade.
	if r, p := env.request(t, http.MethodPut, questionOf(t, env, f.assignmentPath())+"/resource-limit", map[string]any{
		"cpu_time_ms": 3000, "memory_mb": 128, "max_processes": 8,
		"timeout_s": 6, "max_output_bytes": 1 << 20, "tmpfs_size_mb": 32,
	}, f.lecturerAccess); r.StatusCode != http.StatusOK {
		t.Fatalf("update resource limit = %d, %#v", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodPut, f.assignmentPath(), map[string]any{
		"title": "Renamed", "description": "",
		"deadline_at": "2099-10-20T12:00:00Z", "late_until_at": "2099-10-21T12:00:00Z",
	}, f.lecturerAccess); r.StatusCode != http.StatusOK {
		t.Fatalf("update assignment = %d, %#v", r.StatusCode, p)
	}
	if r, _ := env.request(t, http.MethodDelete,
		fmt.Sprintf("%s/enrollments/%d", f.coursePath, f.otherStudent.ID), nil, f.lecturerAccess); r.StatusCode != http.StatusNotFound {
		t.Fatalf("remove a student who is not enrolled = %d; want 404", r.StatusCode)
	}
	if r, p := env.request(t, http.MethodPost, f.coursePath+"/enrollments", map[string]string{
		"email": f.otherStudent.Email,
	}, f.lecturerAccess); r.StatusCode != http.StatusNoContent {
		t.Fatalf("enroll = %d, %#v", r.StatusCode, p)
	}
	if r, _ := env.request(t, http.MethodDelete,
		fmt.Sprintf("%s/enrollments/%d", f.coursePath, f.otherStudent.ID), nil, f.lecturerAccess); r.StatusCode != http.StatusNoContent {
		t.Fatalf("remove enrollment = %d", r.StatusCode)
	}
	addTestCase(t, env, f, "tc_01", 1)
	submissionID := uploadAsStudent(t, env, f, f.assignmentID)
	if _, err := env.jobs.Dequeue(t.Context()); err != nil {
		t.Fatal(err)
	}
	gradeLikeAWorker(t, env, submissionID)

	if r, p := env.request(t, http.MethodPost, fmt.Sprintf("/api/v1/submissions/%d/regrade", submissionID), nil, f.lecturerAccess); r.StatusCode != http.StatusAccepted {
		t.Fatalf("regrade submission = %d, %#v", r.StatusCode, p)
	}
	gradeLikeAWorker(t, env, submissionID)
	if _, err := env.jobs.Dequeue(t.Context()); err != nil {
		t.Fatal(err)
	}
	if r, p := env.request(t, http.MethodPost, f.assignmentPath()+"/regrade", nil, f.adminAccess); r.StatusCode != http.StatusAccepted {
		t.Fatalf("regrade assignment = %d, %#v", r.StatusCode, p)
	}

	if r, _ := env.request(t, http.MethodDelete, f.assignmentPath(), nil, f.adminAccess); r.StatusCode != http.StatusConflict {
		t.Fatalf("delete an assignment with submissions = %d; want 409", r.StatusCode)
	}

	rows = auditRows(t, env)
	want := []struct {
		event string
		actor int64
	}{
		{audit.EventTestCaseCreated, f.lecturer.ID},
		{audit.EventTestCaseUpdated, f.admin.ID},
		{audit.EventTestCaseDeleted, f.admin.ID},
		{audit.EventResourceLimitChanged, f.lecturer.ID},
		{audit.EventAssignmentUpdated, f.lecturer.ID},
		{audit.EventEnrollmentAdded, f.lecturer.ID},
		{audit.EventEnrollmentRemoved, f.lecturer.ID},
		{audit.EventSubmissionRegraded, f.lecturer.ID},
		{audit.EventAssignmentRegraded, f.admin.ID},
	}
	for _, w := range want {
		if got := lastEvent(t, rows, w.event); got.UserID != w.actor {
			t.Errorf("%s written by user %d; want %d", w.event, got.UserID, w.actor)
		}
	}
	// Removing a student who is not enrolled changed nothing, so it wrote nothing.
	if n := countEvents(rows, audit.EventEnrollmentRemoved); n != 1 {
		t.Errorf("%d ENROLLMENT_REMOVED rows; want 1 (the failed removal must not log)", n)
	}
	if got := lastEvent(t, rows, audit.EventSubmissionRegraded); got.SubmissionID == nil || *got.SubmissionID != submissionID {
		t.Errorf("SUBMISSION_REGRADED submission_id = %v; want %d", got.SubmissionID, submissionID)
	}

	for _, row := range rows {
		if strings.Contains(row.Detail, "SECRET") {
			t.Errorf("%s detail leaks a hidden test case: %s", row.Event, row.Detail)
		}
	}
	// The administrator sees the new events in the existing log endpoint.
	response, listed := env.request(t, http.MethodGet, "/api/v1/admin/audit-logs?page_size=100", nil, f.adminAccess)
	if response.StatusCode != http.StatusOK || len(pageItems(t, listed)) != len(rows) {
		t.Fatalf("admin audit log = %d with %d items; want %d", response.StatusCode, len(pageItems(t, listed)), len(rows))
	}
}

// A change that fails writes no audit row: the row and the change share one transaction.
func TestFailedChangeLeavesNoAuditRow(t *testing.T) {
	env := newTestEnvironment(t)
	f := newRegradeFixture(t, env)
	before := len(auditRows(t, env))

	response, _ := env.request(t, http.MethodPost, questionOf(t, env, f.assignmentPath())+"/testcases", map[string]any{
		"external_id": "tc_bad", "input": "", "expected_output": "", "weight": 0,
		"is_hidden": false, "match_mode": "EXACT",
	}, f.lecturerAccess)
	if response.StatusCode == http.StatusCreated {
		t.Fatalf("a test case with weight 0 was created")
	}
	if after := len(auditRows(t, env)); after != before {
		t.Fatalf("a refused request wrote %d audit rows", after-before)
	}
}

// The bulk operations and the deletion of an assignment are logged too, once each, with the counts
// of what they changed and never with the test cases' content.
func TestBulkImportsAndAssignmentDeletionAreAudited(t *testing.T) {
	f := newYAMLFixture(t)
	env := f.env
	ani, _ := createCourseTestUser(t, env, "Ani", "ani@example.test", auth.RoleStudent)

	response, payload := importCSV(t, env, f.coursePath+"/enrollments/import",
		"name,email\nAni,"+ani.Email+"\n", f.lecturerAccess)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("import enrollments = %d, %#v", response.StatusCode, payload)
	}
	document := "schema_version: 1\nresource_limit:\n  cpu_time_ms: 2500\n  memory_mb: 64\n  tmpfs_size_mb: 32\n" +
		"  max_processes: 5\n  timeout_s: 5\n  max_output_bytes: 1048576\n" +
		"test_cases:\n  - external_id: tc_01\n    input: SECRET-INPUT\n    expected_output: SECRET-OUTPUT\n" +
		"    weight: 10\n    match_mode: EXACT\n    is_hidden: true\n"
	if status, body := f.importYAML(t, f.questionPath, document, f.lecturerAccess); status != http.StatusOK {
		t.Fatalf("import test cases = %d, %#v", status, body)
	}
	// An import that changes nothing writes nothing.
	if status, body := f.importYAML(t, f.questionPath, document, f.lecturerAccess); status != http.StatusOK {
		t.Fatalf("repeat import = %d, %#v", status, body)
	}
	emptyID, emptyPath := f.newAssignment(t, "Empty")
	if r, _ := env.request(t, http.MethodDelete, emptyPath, nil, f.adminAccess); r.StatusCode != http.StatusNoContent {
		t.Fatalf("delete an assignment without submissions = %d", r.StatusCode)
	}

	rows := auditRows(t, env)
	imported := lastEvent(t, rows, audit.EventEnrollmentsImported)
	if imported.detail(t)["enrolled"] != float64(1) {
		t.Errorf("ENROLLMENTS_IMPORTED detail = %s; want 1 enrolled", imported.Detail)
	}
	if n := countEvents(rows, audit.EventTestCasesImported); n != 1 {
		t.Errorf("%d TESTCASES_IMPORTED rows; want 1 (the repeat changed nothing)", n)
	}
	if d := lastEvent(t, rows, audit.EventTestCasesImported).detail(t); d["created"] != float64(1) || d["resource_limit_changed"] != true {
		t.Errorf("TESTCASES_IMPORTED detail = %v; want 1 created and a limit change", d)
	}
	deleted := lastEvent(t, rows, audit.EventAssignmentDeleted)
	if deleted.UserID == 0 || deleted.detail(t)["assignment_id"] != float64(emptyID) || deleted.detail(t)["title"] != "Empty" {
		t.Errorf("ASSIGNMENT_DELETED row = %+v; want assignment %d titled Empty", deleted, emptyID)
	}
	for _, row := range rows {
		if strings.Contains(row.Detail, "SECRET") {
			t.Errorf("%s detail leaks a hidden test case: %s", row.Event, row.Detail)
		}
	}
}
