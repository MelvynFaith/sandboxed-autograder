package api

import (
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"
)

// TestUploadRefusedWhenTheQuestionLanguageChangesMidUpload makes the race of FR-04 deterministic. The
// handler reads the question's languages, checks the file against them, and Create checks again under a
// FOR SHARE lock. Here a lecturer's transaction holds the question row with a new language list that is
// not committed yet: the upload passes the first check (it sees the old list), waits for the lock, and
// must be refused with 409 language_changed once the lecturer commits. Nothing may be left behind: no
// submission row and no stored file.
func TestUploadRefusedWhenTheQuestionLanguageChangesMidUpload(t *testing.T) {
	env := newTestEnvironment(t)
	f := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)

	lecturerTx, err := env.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer lecturerTx.Rollback(t.Context())
	if _, err := lecturerTx.Exec(t.Context(),
		`UPDATE questions SET languages = ARRAY['javascript'] WHERE assignment_id = $1`, f.assignmentID); err != nil {
		t.Fatal(err)
	}

	type outcome struct {
		response *http.Response
		payload  map[string]any
	}
	done := make(chan outcome, 1)
	go func() {
		response, payload := env.uploadIn(t, f.assignmentID, "python", "solution.py", []byte("print(1)\n"), f.studentAccess)
		done <- outcome{response, payload}
	}()

	// Wait until the upload is blocked on the lecturer's row lock, so the order of the two is certain.
	deadline := time.Now().Add(10 * time.Second)
	for {
		var waiting int
		if err := env.pool.QueryRow(t.Context(), `
			SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()
		`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting > 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the upload never waited for the question row; the race was not set up")
		}
		select {
		case early := <-done:
			t.Fatalf("upload finished before the lecturer committed: %d, %#v", early.response.StatusCode, early.payload)
		case <-time.After(20 * time.Millisecond):
		}
	}
	if err := lecturerTx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}

	select {
	case got := <-done:
		if got.response.StatusCode != http.StatusConflict {
			t.Fatalf("upload in a language removed meanwhile = %d, %#v; want 409", got.response.StatusCode, got.payload)
		}
		assertError(t, got.payload, "language_changed")
	case <-time.After(10 * time.Second):
		t.Fatal("the upload did not finish after the lecturer committed")
	}

	var rows int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM submissions`).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(env.codeDir); err != nil || rows != 0 || len(entries) != 0 {
		t.Fatalf("after the refused upload: %d rows, files %v, err %v; want no row and no file", rows, entries, err)
	}

	// The student can still submit in the language the question now uses.
	response, payload := env.uploadIn(t, f.assignmentID, "javascript", "solution.js", []byte("console.log(1)\n"), f.studentAccess)
	if response.StatusCode != http.StatusAccepted {
		t.Fatalf("upload in the new language = %d, %#v; want 202", response.StatusCode, payload)
	}
	if got := fmt.Sprint(payload["language"]); got != "javascript" {
		t.Fatalf("submission language = %q; want javascript", got)
	}
}
