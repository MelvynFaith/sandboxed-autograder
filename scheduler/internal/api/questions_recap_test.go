package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"testing"
	"time"
)

// addQuestion creates a second question on the assignment and returns its id.
func addQuestion(t *testing.T, env *testEnvironment, assignmentPath, token string) int64 {
	t.Helper()
	response, payload := env.request(t, http.MethodPost, assignmentPath+"/questions", questionBody(nil), token)
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("add question = %d, %#v", response.StatusCode, payload)
	}
	return int64Field(t, payload, "id")
}

// insertQuestionSubmission stores a graded or waiting submission to one question of the assignment.
func insertQuestionSubmission(t *testing.T, env *testEnvironment, userID, assignmentID, questionID int64,
	status string, at time.Time, score, max *int) {
	t.Helper()
	if _, err := env.pool.Exec(t.Context(), `
		INSERT INTO submissions (user_id, assignment_id, question_id, code_path, original_filename, size_bytes,
			status, total_score, max_score, submitted_at, language)
		VALUES ($1, $2, $3, $4, 'solution.py', 1, $5, $6, $7, $8, 'python')`,
		userID, assignmentID, questionID, fmt.Sprintf("test/recap/%d/%d", questionID, at.UnixNano()),
		status, score, max, at); err != nil {
		t.Fatalf("insert question submission: %v", err)
	}
}

// uploadToQuestion posts a .py file with the given form fields, so a test can choose question_id.
func uploadToQuestion(t *testing.T, env *testEnvironment, fields map[string]string, token string) (*http.Response, map[string]any) {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	for name, value := range fields {
		if err := writer.WriteField(name, value); err != nil {
			t.Fatal(err)
		}
	}
	part, err := writer.CreateFormFile("file", "solution.py")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write([]byte("print(1)")); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	request, err := http.NewRequest(http.MethodPost, env.server.URL+"/api/v1/submissions", &body)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", writer.FormDataContentType())
	request.Header.Set("Authorization", "Bearer "+token)
	response, err := env.server.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = response.Body.Close() })
	payload := map[string]any{}
	if err := json.NewDecoder(response.Body).Decode(&payload); err != nil {
		t.Fatalf("decode upload response (status %d): %v", response.StatusCode, err)
	}
	return response, payload
}

// TestRecapSumsTheBestSubmissionOfEachQuestion checks the assignment score: the sum of each live
// question's best graded submission, one recap column per question, and a deleted question leaving
// the sum once it is deleted.
func TestRecapSumsTheBestSubmissionOfEachQuestion(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", fixture.assignmentID)
	first := firstQuestionID(t, env, assignmentPath)
	second := addQuestion(t, env, assignmentPath, fixture.lecturerAccess)
	base := time.Date(2026, 10, 19, 8, 0, 0, 0, time.UTC)

	// Question 1: a lower score first, then the best. Question 2: one graded submission.
	insertQuestionSubmission(t, env, fixture.student.ID, fixture.assignmentID, first, "COMPLETED", base, resultsTestScore(10), resultsTestScore(100))
	insertQuestionSubmission(t, env, fixture.student.ID, fixture.assignmentID, first, "COMPLETED", base.Add(time.Hour), resultsTestScore(40), resultsTestScore(100))
	insertQuestionSubmission(t, env, fixture.student.ID, fixture.assignmentID, second, "COMPLETED", base, resultsTestScore(30), resultsTestScore(50))

	recap := func() map[string]any {
		t.Helper()
		response, payload := env.request(t, http.MethodGet, assignmentPath+"/results?page=1&page_size=100", nil, fixture.lecturerAccess)
		if response.StatusCode != http.StatusOK {
			t.Fatalf("GET results = %d, %#v", response.StatusCode, payload)
		}
		for _, raw := range pageItems(t, payload) {
			item := raw.(map[string]any)
			if int64Field(t, item, "user_id") == fixture.student.ID {
				return item
			}
		}
		t.Fatal("the student is missing from the recap")
		return nil
	}

	row := recap()
	if row["total_score"] != float64(70) || row["max_score"] != float64(150) {
		t.Fatalf("assignment score = %v/%v; want 70/150 (40 of 100 and 30 of 50)", row["total_score"], row["max_score"])
	}
	questions, ok := row["questions"].([]any)
	if !ok || len(questions) != 2 {
		t.Fatalf("questions = %#v; want one cell per live question", row["questions"])
	}
	if cell := questions[0].(map[string]any)["best_submission"].(map[string]any); cell["total_score"] != float64(40) {
		t.Fatalf("question 1 best = %#v; want the 40, not the earlier 10", cell)
	}

	// Deleting question 2 keeps its grades but takes it out of the score and the columns.
	if response, payload := env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/questions/%d", second), nil, fixture.lecturerAccess); response.StatusCode != http.StatusNoContent {
		t.Fatalf("delete question 2 = %d, %#v", response.StatusCode, payload)
	}
	row = recap()
	if row["total_score"] != float64(40) || row["max_score"] != float64(100) {
		t.Fatalf("after the delete: %v/%v; want 40/100", row["total_score"], row["max_score"])
	}
	if questions, _ := row["questions"].([]any); len(questions) != 1 {
		t.Fatalf("after the delete questions = %#v; want one column", row["questions"])
	}
}

// TestSubmissionNamesItsQuestion checks upload routing on an assignment with two questions: assignment_id
// alone is refused, and question_id sends the file to that question.
func TestSubmissionNamesItsQuestion(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", fixture.assignmentID)
	second := addQuestion(t, env, assignmentPath, fixture.lecturerAccess)
	assignment := fmt.Sprint(fixture.assignmentID)

	refused, refusedPayload := uploadToQuestion(t, env, map[string]string{"assignment_id": assignment}, fixture.studentAccess)
	if refused.StatusCode != http.StatusBadRequest {
		t.Fatalf("upload without a question = %d, %#v; want 400", refused.StatusCode, refusedPayload)
	}
	assertError(t, refusedPayload, "question_required")

	accepted, acceptedPayload := uploadToQuestion(t, env, map[string]string{
		"assignment_id": assignment, "question_id": fmt.Sprint(second),
	}, fixture.studentAccess)
	if accepted.StatusCode != http.StatusAccepted {
		t.Fatalf("upload to question 2 = %d, %#v; want 202", accepted.StatusCode, acceptedPayload)
	}
	if got := int64Field(t, acceptedPayload, "question_id"); got != second {
		t.Fatalf("submission question_id = %d; want %d", got, second)
	}
}

// TestRecapLeavesPracticeScoresOut checks that a practice assignment's submissions are listed in the
// recap without scores: they never add to a student's grade, while a graded assignment still sums them.
func TestRecapLeavesPracticeScoresOut(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", fixture.assignmentID)
	first := firstQuestionID(t, env, assignmentPath)
	insertQuestionSubmission(t, env, fixture.student.ID, fixture.assignmentID, first, "COMPLETED",
		time.Date(2026, 10, 19, 8, 0, 0, 0, time.UTC), resultsTestScore(40), resultsTestScore(100))

	// Turning the assignment into a practice (no deadline, no grade).
	if response, payload := env.request(t, http.MethodPut, assignmentPath,
		map[string]any{"title": "Latihan", "description": "x", "kind": "PRACTICE"}, fixture.lecturerAccess); response.StatusCode != http.StatusOK {
		t.Fatalf("PUT practice = %d, %#v", response.StatusCode, payload)
	}

	response, payload := env.request(t, http.MethodGet, assignmentPath+"/results?page=1&page_size=100", nil, fixture.lecturerAccess)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("GET results = %d, %#v", response.StatusCode, payload)
	}
	if payload["kind"] != "PRACTICE" {
		t.Fatalf("recap kind = %v; want PRACTICE", payload["kind"])
	}
	var row map[string]any
	for _, raw := range pageItems(t, payload) {
		if item := raw.(map[string]any); int64Field(t, item, "user_id") == fixture.student.ID {
			row = item
		}
	}
	if row == nil {
		t.Fatal("the student is missing from the recap")
	}
	if row["total_score"] != nil || row["max_score"] != nil {
		t.Fatalf("practice totals = %v/%v; want none", row["total_score"], row["max_score"])
	}
	if row["submission_count"] != float64(1) {
		t.Fatalf("submission_count = %v; want 1", row["submission_count"])
	}
	latest, ok := row["latest_submission"].(map[string]any)
	if !ok || latest["status"] != "COMPLETED" || latest["total_score"] != nil {
		t.Fatalf("latest submission = %#v; want COMPLETED with no score", row["latest_submission"])
	}
	questions, _ := row["questions"].([]any)
	if len(questions) != 1 || questions[0].(map[string]any)["best_submission"] != nil {
		t.Fatalf("questions = %#v; want one column with no best submission", row["questions"])
	}
}
