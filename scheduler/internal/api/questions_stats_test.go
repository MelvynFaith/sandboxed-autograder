package api

import (
	"fmt"
	"net/http"
	"testing"
)

// questionItems lists the questions of an assignment as the API gives them, as raw objects.
func questionItems(t *testing.T, env *testEnvironment, assignmentID int64, token string) []map[string]any {
	t.Helper()
	response, payload := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/assignments/%d/questions", assignmentID), nil, token)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("list questions = %d, %#v; want 200", response.StatusCode, payload)
	}
	raw, ok := payload["items"].([]any)
	if !ok {
		t.Fatalf("list questions items = %#v; want an array", payload["items"])
	}
	items := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		items = append(items, item.(map[string]any))
	}
	return items
}

// TestQuestionListGivesTheTestCaseFiguresToManagersOnly checks the figures next to each question: the
// number of test cases, how many are hidden, and the highest score (the sum of the weights). Retired test
// cases are not counted, a question without test cases says zero, and a student gets none of the figures,
// so the number of hidden tests stays between the lecturer and the platform (FR-03).
func TestQuestionListGivesTheTestCaseFiguresToManagersOnly(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	assignmentPath := f.assignmentPath()
	firstID := questionIDs(t, env, f.assignmentID, f.lecturerAccess)[0]
	secondID := addQuestion(t, env, assignmentPath, f.lecturerAccess)

	addTestCase(t, env, f, "tc_1", 3)
	addTestCase(t, env, f, "tc_2", 5)
	response, payload := env.request(t, http.MethodPost, fmt.Sprintf("/api/v1/questions/%d/testcases", firstID), map[string]any{
		"external_id": "tc_hidden", "input": "in", "expected_output": "out",
		"weight": 2, "is_hidden": true, "match_mode": "EXACT",
	}, f.lecturerAccess)
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("create hidden test case = %d, %#v", response.StatusCode, payload)
	}
	retired := int64Field(t, payload, "id")
	// A retired test case (kept because results point at it) is not part of the figures.
	if _, err := env.pool.Exec(t.Context(), `UPDATE test_cases SET is_deleted = true WHERE id = $1`, retired); err != nil {
		t.Fatal(err)
	}
	response, payload = env.request(t, http.MethodPost, fmt.Sprintf("/api/v1/questions/%d/testcases", firstID), map[string]any{
		"external_id": "tc_hidden_live", "input": "in", "expected_output": "out",
		"weight": 4, "is_hidden": true, "match_mode": "EXACT",
	}, f.lecturerAccess)
	if response.StatusCode != http.StatusCreated {
		t.Fatalf("create second hidden test case = %d, %#v", response.StatusCode, payload)
	}

	items := questionItems(t, env, f.assignmentID, f.lecturerAccess)
	if len(items) != 2 || int64Field(t, items[0], "id") != firstID || int64Field(t, items[1], "id") != secondID {
		t.Fatalf("lecturer list = %#v; want the two questions in order", items)
	}
	want := []map[string]int64{
		{"test_case_count": 3, "hidden_test_case_count": 1, "max_score": 12},
		{"test_case_count": 0, "hidden_test_case_count": 0, "max_score": 0},
	}
	for i, figures := range want {
		for key, value := range figures {
			// Zero is a valid figure here, which int64Field refuses.
			if got, ok := items[i][key].(float64); !ok || int64(got) != value {
				t.Errorf("question %d %s = %#v; want %d", i+1, key, items[i][key], value)
			}
		}
	}

	for _, item := range questionItems(t, env, f.assignmentID, f.studentAccess) {
		for _, key := range []string{"test_case_count", "hidden_test_case_count", "max_score"} {
			if _, present := item[key]; present {
				t.Errorf("student list has %q; want no test case figures", key)
			}
		}
	}
}
