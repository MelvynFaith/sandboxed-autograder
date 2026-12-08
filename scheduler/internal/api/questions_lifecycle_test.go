package api

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"
)

// questionIDs returns the ids of the questions listed for an assignment, in the order the API gives them.
func questionIDs(t *testing.T, env *testEnvironment, assignmentID int64, token string) []int64 {
	t.Helper()
	response, payload := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/assignments/%d/questions", assignmentID), nil, token)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("list questions = %d, %#v; want 200", response.StatusCode, payload)
	}
	items, ok := payload["items"].([]any)
	if !ok {
		t.Fatalf("list questions items = %#v; want an array (never null)", payload["items"])
	}
	ids := make([]int64, 0, len(items))
	for _, item := range items {
		ids = append(ids, int64Field(t, item.(map[string]any), "id"))
	}
	return ids
}

// TestQuestionListGetAndDelete covers the read and delete routes of an assignment with several questions
// (FR-04): the list is ordered and hides deleted questions, a student sees only the questions of a course
// they are enrolled in, and a question that has a submission is kept while an unused one is removed.
func TestQuestionListGetAndDelete(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", f.assignmentID)
	second := addQuestion(t, env, assignmentPath, f.lecturerAccess)
	third := addQuestion(t, env, assignmentPath, f.lecturerAccess)
	first := questionIDs(t, env, f.assignmentID, f.lecturerAccess)[0]

	if got := questionIDs(t, env, f.assignmentID, f.studentAccess); len(got) != 3 || got[1] != second || got[2] != third {
		t.Fatalf("student list = %v; want the three questions in order [%d %d %d]", got, first, second, third)
	}
	for name, token := range map[string]string{"other student": f.otherStudentAuth, "other lecturer": f.otherLecturerAuth} {
		response, payload := env.request(t, http.MethodGet, assignmentPath+"/questions", nil, token)
		if response.StatusCode != http.StatusNotFound {
			t.Fatalf("%s lists questions = %d, %#v; want 404", name, response.StatusCode, payload)
		}
		assertError(t, payload, "not_found")
		response, payload = env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/questions/%d", second), nil, token)
		if response.StatusCode != http.StatusNotFound {
			t.Fatalf("%s reads a question = %d, %#v; want 404", name, response.StatusCode, payload)
		}
	}
	response, payload := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/questions/%d", second), nil, f.studentAccess)
	if response.StatusCode != http.StatusOK || int64Field(t, payload, "id") != second {
		t.Fatalf("student reads an enrolled question = %d, %#v; want 200", response.StatusCode, payload)
	}

	// A student may not delete; the lecturer of another course may not either, and learns nothing.
	for name, token := range map[string]string{"student": f.studentAccess, "other lecturer": f.otherLecturerAuth} {
		response, payload := env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/questions/%d", second), nil, token)
		if response.StatusCode != http.StatusNotFound {
			t.Fatalf("%s deletes a question = %d, %#v; want 404", name, response.StatusCode, payload)
		}
	}
	if got := questionIDs(t, env, f.assignmentID, f.lecturerAccess); len(got) != 3 {
		t.Fatalf("refused deletes changed the list to %v; want all three questions", got)
	}

	// An unused question is removed; one with a submission is kept, only hidden.
	insertQuestionSubmission(t, env, f.student.ID, f.assignmentID, third, "COMPLETED", time.Now().UTC(), nil, nil)
	for _, id := range []int64{second, third} {
		response, payload := env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/questions/%d", id), nil, f.lecturerAccess)
		if response.StatusCode != http.StatusNoContent {
			t.Fatalf("lecturer deletes question %d = %d, %#v; want 204", id, response.StatusCode, payload)
		}
	}
	if got := questionIDs(t, env, f.assignmentID, f.studentAccess); len(got) != 1 || got[0] != first {
		t.Fatalf("list after the deletes = %v; want only [%d]", got, first)
	}
	var rows, kept int
	if err := env.pool.QueryRow(t.Context(), `
		SELECT count(*), count(*) FILTER (WHERE is_deleted) FROM questions WHERE id = ANY($1)
	`, []int64{second, third}).Scan(&rows, &kept); err != nil {
		t.Fatal(err)
	}
	if rows != 1 || kept != 1 {
		t.Fatalf("after the deletes: %d rows, %d marked deleted; want the used question kept and marked, the unused one gone", rows, kept)
	}
	// Deleting again, or reading a deleted question, is a plain 404.
	response, payload = env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/questions/%d", third), nil, f.lecturerAccess)
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("delete of a deleted question = %d, %#v; want 404", response.StatusCode, payload)
	}
	response, payload = env.request(t, http.MethodGet, "/api/v1/questions/not-a-number", nil, f.lecturerAccess)
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("read of a malformed id = %d, %#v; want 404", response.StatusCode, payload)
	}
}

// TestLastQuestionCannotBeDeleted checks that an assignment keeps at least one question: deleting the
// only one answers 409 last_question and changes nothing, while with a second question either can go.
func TestLastQuestionCannotBeDeleted(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", f.assignmentID)
	only := questionIDs(t, env, f.assignmentID, f.lecturerAccess)[0]
	deletePath := func(id int64) string { return fmt.Sprintf("/api/v1/questions/%d", id) }

	response, payload := env.request(t, http.MethodDelete, deletePath(only), nil, f.lecturerAccess)
	if response.StatusCode != http.StatusConflict {
		t.Fatalf("delete of the only question = %d, %#v; want 409", response.StatusCode, payload)
	}
	assertError(t, payload, "last_question")
	if got := questionIDs(t, env, f.assignmentID, f.lecturerAccess); len(got) != 1 || got[0] != only {
		t.Fatalf("questions after the refused delete = %v; want [%d]", got, only)
	}

	// With a second question the first can go; the one that is left is then protected in turn.
	second := addQuestion(t, env, assignmentPath, f.lecturerAccess)
	response, payload = env.request(t, http.MethodDelete, deletePath(only), nil, f.lecturerAccess)
	if response.StatusCode != http.StatusNoContent {
		t.Fatalf("delete with a second question = %d, %#v; want 204", response.StatusCode, payload)
	}
	response, payload = env.request(t, http.MethodDelete, deletePath(second), nil, f.lecturerAccess)
	if response.StatusCode != http.StatusConflict {
		t.Fatalf("delete of the remaining question = %d, %#v; want 409", response.StatusCode, payload)
	}
	assertError(t, payload, "last_question")
	// A question that is already deleted is still a plain 404, not a conflict.
	response, payload = env.request(t, http.MethodDelete, deletePath(only), nil, f.lecturerAccess)
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("delete of a deleted question = %d, %#v; want 404", response.StatusCode, payload)
	}
}

// TestConcurrentDeletesKeepOneQuestion deletes both questions of an assignment at the same time: the
// assignment lock makes exactly one of them succeed.
func TestConcurrentDeletesKeepOneQuestion(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", f.assignmentID)
	first := questionIDs(t, env, f.assignmentID, f.lecturerAccess)[0]
	second := addQuestion(t, env, assignmentPath, f.lecturerAccess)

	statuses := make(chan int, 2)
	for _, id := range []int64{first, second} {
		go func() {
			response, _ := env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/questions/%d", id), nil, f.lecturerAccess)
			statuses <- response.StatusCode
		}()
	}
	deleted, refused := 0, 0
	for range 2 {
		switch status := <-statuses; status {
		case http.StatusNoContent:
			deleted++
		case http.StatusConflict:
			refused++
		default:
			t.Fatalf("concurrent delete answered %d; want 204 or 409", status)
		}
	}
	if deleted != 1 || refused != 1 {
		t.Fatalf("concurrent deletes: %d deleted, %d refused; want exactly one of each", deleted, refused)
	}
	if got := questionIDs(t, env, f.assignmentID, f.lecturerAccess); len(got) != 1 {
		t.Fatalf("questions left = %v; want exactly one", got)
	}
}

// TestQuestionResourceLimitIsPerQuestion checks that each question of an assignment keeps its own limit
// (SRS 7.2: ResourceLimit belongs to the question) and that only a manager may change it.
func TestQuestionResourceLimitIsPerQuestion(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", f.assignmentID)
	second := addQuestion(t, env, assignmentPath, f.lecturerAccess)
	first := questionIDs(t, env, f.assignmentID, f.lecturerAccess)[0]
	limitPath := func(id int64) string { return fmt.Sprintf("/api/v1/questions/%d/resource-limit", id) }

	changed := map[string]int{
		"cpu_time_ms": 3000, "memory_mb": 96, "max_processes": 8,
		"timeout_s": 7, "max_output_bytes": 1 << 19, "tmpfs_size_mb": 48,
	}
	response, payload := env.request(t, http.MethodPut, limitPath(second), changed, f.lecturerAccess)
	if response.StatusCode != http.StatusOK || payload["memory_mb"] != float64(96) {
		t.Fatalf("lecturer updates the limit = %d, %#v; want 200 with memory_mb 96", response.StatusCode, payload)
	}
	response, payload = env.request(t, http.MethodGet, limitPath(first), nil, f.studentAccess)
	if response.StatusCode != http.StatusOK || payload["memory_mb"] != float64(64) {
		t.Fatalf("limit of the other question = %d, %#v; want 200 and the untouched memory_mb 64", response.StatusCode, payload)
	}
	response, payload = env.request(t, http.MethodGet, limitPath(second), nil, f.studentAccess)
	if response.StatusCode != http.StatusOK || payload["timeout_s"] != float64(7) {
		t.Fatalf("student reads the changed limit = %d, %#v; want 200 and timeout_s 7", response.StatusCode, payload)
	}

	// The invariant 2 x max_output_bytes < tmpfs < memory (SRS 3.2.1.4) is checked when the limit is saved.
	broken := map[string]int{
		"cpu_time_ms": 3000, "memory_mb": 64, "max_processes": 8,
		"timeout_s": 7, "max_output_bytes": 1 << 25, "tmpfs_size_mb": 32,
	}
	response, payload = env.request(t, http.MethodPut, limitPath(second), broken, f.lecturerAccess)
	if response.StatusCode != http.StatusBadRequest {
		t.Fatalf("limit that breaks the tmpfs invariant = %d, %#v; want 400", response.StatusCode, payload)
	}
	assertError(t, payload, "invalid_resource_limit")

	for name, token := range map[string]string{"student": f.studentAccess, "other lecturer": f.otherLecturerAuth} {
		response, payload := env.request(t, http.MethodPut, limitPath(second), changed, token)
		if response.StatusCode != http.StatusNotFound {
			t.Fatalf("%s changes a limit = %d, %#v; want 404", name, response.StatusCode, payload)
		}
	}
	response, payload = env.request(t, http.MethodGet, limitPath(second), nil, f.otherStudentAuth)
	if response.StatusCode != http.StatusNotFound {
		t.Fatalf("a student outside the course reads a limit = %d, %#v; want 404", response.StatusCode, payload)
	}
}

// TestQuestionUpdateIsManagerOnly checks PUT /questions/{id}: a manager changes the title and the
// languages, and neither a student nor the lecturer of another course can.
func TestQuestionUpdateIsManagerOnly(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	second := addQuestion(t, env, fmt.Sprintf("/api/v1/assignments/%d", f.assignmentID), f.lecturerAccess)
	path := fmt.Sprintf("/api/v1/questions/%d", second)

	response, payload := env.request(t, http.MethodPut, path, questionBody(map[string]any{
		"title": "Renamed", "languages": []string{"python", "javascript"},
	}), f.lecturerAccess)
	if response.StatusCode != http.StatusOK || payload["title"] != "Renamed" {
		t.Fatalf("lecturer updates a question = %d, %#v; want 200 and the new title", response.StatusCode, payload)
	}
	if got := languageList(t, payload["languages"]); got != "python,javascript" {
		t.Fatalf("languages after the update = %q; want python,javascript", got)
	}
	for name, token := range map[string]string{"student": f.studentAccess, "other lecturer": f.otherLecturerAuth} {
		response, payload := env.request(t, http.MethodPut, path, questionBody(map[string]any{"title": "Hijacked"}), token)
		if response.StatusCode != http.StatusNotFound {
			t.Fatalf("%s updates a question = %d, %#v; want 404", name, response.StatusCode, payload)
		}
	}
	response, payload = env.request(t, http.MethodGet, path, nil, f.lecturerAccess)
	if response.StatusCode != http.StatusOK || payload["title"] != "Renamed" {
		t.Fatalf("title after the refused updates = %#v; want Renamed", payload["title"])
	}
}

// TestUploadIsRolledBackWhenTheQueueRefuses checks the cleanup of an accepted upload whose job cannot be
// queued: the student gets a server error, and neither the QUEUED row nor the stored file is left behind
// (a leftover QUEUED row would hold the student's one active slot, FR-14, until a worker that never
// receives it finishes).
func TestUploadIsRolledBackWhenTheQueueRefuses(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	env.jobs.mu.Lock()
	env.jobs.failWith = errors.New("queue is full")
	env.jobs.mu.Unlock()

	response, payload := env.upload(t, f.assignmentID, "solution.py", []byte("print(1)\n"), f.studentAccess)
	if response.StatusCode != http.StatusInternalServerError {
		t.Fatalf("upload while the queue refuses = %d, %#v; want 500", response.StatusCode, payload)
	}
	var rows int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM submissions`).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 0 {
		t.Fatalf("%d submission rows after the refused enqueue; want none", rows)
	}
	if entries, err := os.ReadDir(env.codeDir); err != nil || len(entries) != 0 {
		t.Fatalf("code directory after the refused enqueue = %v, %v; want it empty", entries, err)
	}

	// The slot is free again: once the queue works, the same student's upload is accepted.
	env.jobs.mu.Lock()
	env.jobs.failWith = nil
	env.jobs.mu.Unlock()
	response, payload = env.upload(t, f.assignmentID, "solution.py", []byte("print(1)\n"), f.studentAccess)
	if response.StatusCode != http.StatusAccepted {
		t.Fatalf("upload after the queue recovers = %d, %#v; want 202", response.StatusCode, payload)
	}
}
