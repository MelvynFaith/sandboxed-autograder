package api

import (
	"errors"
	"fmt"
	"net/http"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
)

// A question whose test cases cannot all run to their timeout within the worker's deadline is refused
// when it is made, whichever request would take it there.
func TestGradingTimeIsLimited(t *testing.T) {
	env := newTestEnvironment(t)
	f := newRegradeFixture(t, env)
	question := questionOf(t, env, f.assignmentPath())
	var questionID int64
	if _, err := fmt.Sscanf(question, "/api/v1/questions/%d", &questionID); err != nil {
		t.Fatal(err)
	}
	limit := func(timeoutS int) map[string]any {
		return map[string]any{
			"cpu_time_ms": 1000, "memory_mb": 64, "max_processes": 4, "timeout_s": timeoutS,
			"max_output_bytes": 1048576, "tmpfs_size_mb": 32,
		}
	}
	expect := func(what string, status int, method, path string, body any) {
		t.Helper()
		response, payload := env.request(t, method, path, body, f.lecturerAccess)
		if response.StatusCode != status {
			t.Fatalf("%s = %d, %#v; want %d", what, response.StatusCode, payload, status)
		}
		if status == http.StatusBadRequest {
			assertError(t, payload, "grading_time_exceeded")
		}
	}
	testCase := map[string]any{"input": "1", "expected_output": "1", "weight": 1, "is_hidden": false, "match_mode": "EXACT"}

	expect("a timeout no test case fits", http.StatusBadRequest, http.MethodPut, question+"/resource-limit", limit(834))
	expect("the longest timeout", http.StatusOK, http.MethodPut, question+"/resource-limit", limit(833))
	expect("a new question with too long a timeout", http.StatusBadRequest, http.MethodPost, f.assignmentPath()+"/questions",
		map[string]any{"title": "Q", "description": "", "languages": []string{"python"}, "resource_limit": limit(2_000_000_000)})

	const timeoutS = 10
	full := courses.MaxTestCases(timeoutS)
	expect("ten seconds", http.StatusOK, http.MethodPut, question+"/resource-limit", limit(timeoutS))
	if _, err := env.pool.Exec(t.Context(), `
		INSERT INTO test_cases (question_id, external_id, input, expected_output, weight, is_hidden, match_mode)
		SELECT $1, 'bulk_' || n, '', '', 1, false, 'EXACT' FROM generate_series(1, $2::int) n
	`, questionID, full-1); err != nil {
		t.Fatal(err)
	}
	expect("the last test case that fits", http.StatusCreated, http.MethodPost, question+"/testcases", testCase)
	expect("one more test case", http.StatusBadRequest, http.MethodPost, question+"/testcases", testCase)
	expect("a longer timeout", http.StatusBadRequest, http.MethodPut, question+"/resource-limit", limit(timeoutS+1))

	_, err := courses.NewStore(env.pool).ImportTestCases(t.Context(), questionID, courses.ImportedQuestion{}, nil,
		[]courses.TestCase{{ExternalID: "one_more", Weight: 1, MatchMode: "EXACT"}}, f.lecturer.ID)
	var tooLong *courses.GradingTimeError
	if !errors.As(err, &tooLong) {
		t.Fatalf("import one more test case = %v; want a GradingTimeError", err)
	}
	var count int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM test_cases WHERE question_id = $1`, questionID).Scan(&count); err != nil || count != full {
		t.Fatalf("%d test cases, %v; want the refused ones to be gone and %d left", count, err, full)
	}

	// A question from before the rule can be over it. It can still be changed and made shorter.
	if _, err := env.pool.Exec(t.Context(), `UPDATE resource_limits SET timeout_s = 100 WHERE question_id = $1`, questionID); err != nil {
		t.Fatal(err)
	}
	expect("a shorter timeout that is still too long", http.StatusOK, http.MethodPut, question+"/resource-limit", limit(50))
}
