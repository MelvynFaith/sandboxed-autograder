package api

import (
	"fmt"
	"net/http"
	"testing"
)

// TestSubmissionsNameTheirQuestion checks that a submission says which question it answers, in the answer
// to the upload, in the list and in the detail: on an assignment with several questions a student, and the
// lecturer reading the same row, cannot otherwise tell the submissions of question 1 and question 2 apart.
// A question that has submissions and is deleted is only hidden, so its submissions keep naming it.
func TestSubmissionsNameTheirQuestion(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", f.assignmentID)
	response, payload := env.request(t, http.MethodPost, assignmentPath+"/questions",
		questionBody(map[string]any{"title": "Gandakan"}), f.lecturerAccess)
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("add question = %d, %#v", response.StatusCode, payload)
	}
	second := int64Field(t, payload, "id")
	assignment := fmt.Sprint(f.assignmentID)

	check := func(where string, row map[string]any, position float64, title string) {
		t.Helper()
		if row["question_position"] != position || row["question_title"] != title {
			t.Fatalf("%s: question_position/question_title = %v/%v; want %v/%q", where,
				row["question_position"], row["question_title"], position, title)
		}
	}

	var firstQuestion int64
	if err := env.pool.QueryRow(t.Context(),
		`SELECT id FROM questions WHERE assignment_id = $1 AND position = 1`, f.assignmentID).Scan(&firstQuestion); err != nil {
		t.Fatal(err)
	}
	r1, p1 := uploadToQuestion(t, env, map[string]string{"assignment_id": assignment, "question_id": fmt.Sprint(firstQuestion)}, f.studentAccess)
	r2, p2 := uploadToQuestion(t, env, map[string]string{"assignment_id": assignment, "question_id": fmt.Sprint(second)}, f.studentAccess)
	if r1.StatusCode != http.StatusAccepted || r2.StatusCode != http.StatusAccepted {
		t.Fatalf("uploads = %d, %d (%#v, %#v); want 202 both", r1.StatusCode, r2.StatusCode, p1, p2)
	}
	check("upload answer, question 1", p1, 1, "Submission assignment")
	check("upload answer, question 2", p2, 2, "Gandakan")

	listed, list := env.request(t, http.MethodGet, "/api/v1/submissions?assignment_id="+assignment, nil, f.studentAccess)
	if listed.StatusCode != http.StatusOK {
		t.Fatalf("list = %d, %#v", listed.StatusCode, list)
	}
	items, _ := list["items"].([]any)
	if len(items) != 2 {
		t.Fatalf("list has %d items; want 2", len(items))
	}
	// Newest first: the upload to question 2 is the first row.
	check("list row 1", items[0].(map[string]any), 2, "Gandakan")
	check("list row 2", items[1].(map[string]any), 1, "Submission assignment")

	for name, token := range map[string]string{"student": f.studentAccess, "lecturer": f.lecturerAccess} {
		detail, row := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/submissions/%d", int64Field(t, p2, "id")), nil, token)
		if detail.StatusCode != http.StatusOK {
			t.Fatalf("%s reads the detail = %d, %#v", name, detail.StatusCode, row)
		}
		check("detail for the "+name, row, 2, "Gandakan")
	}

	// Deleting a question that has a submission only hides it; the submission still names it.
	deleted, body := env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/questions/%d", second), nil, f.lecturerAccess)
	if deleted.StatusCode != http.StatusNoContent {
		t.Fatalf("delete question = %d, %#v", deleted.StatusCode, body)
	}
	_, after := env.request(t, http.MethodGet, "/api/v1/submissions?assignment_id="+assignment, nil, f.studentAccess)
	rows, _ := after["items"].([]any)
	if len(rows) != 2 {
		t.Fatalf("list after the delete has %d items; want 2", len(rows))
	}
	check("list row for the deleted question", rows[0].(map[string]any), 2, "Gandakan")
}
