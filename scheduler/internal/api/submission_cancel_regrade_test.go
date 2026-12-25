package api

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/progress"
)

// A regrade puts a graded submission back in the queue. The student who owns it may not cancel it
// there: the old grade is already gone, so a cancel would erase a result the lecturer asked to have
// recomputed and give the attempt back.
func TestCancelRefusesARegrade(t *testing.T) {
	for _, tc := range []struct {
		name string
		path func(f submissionFixture, submissionID int64) string
	}{
		{"one submission", func(_ submissionFixture, id int64) string {
			return fmt.Sprintf("/api/v1/submissions/%d/regrade", id)
		}},
		{"whole assignment", func(f submissionFixture, _ int64) string { return f.assignmentPath() + "/regrade" }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := newTestEnvironment(t)
			f := newRegradeFixture(t, env)
			addTestCase(t, env, f, "tc_01", 1)
			submissionID := uploadAsStudent(t, env, f, f.assignmentID)
			workerTookJob(t, env, submissionID)
			gradeLikeAWorker(t, env, submissionID)

			response, payload := env.request(t, http.MethodPost, tc.path(f, submissionID), nil, f.lecturerAccess)
			if response.StatusCode != http.StatusAccepted {
				t.Fatalf("regrade = %d, %#v", response.StatusCode, payload)
			}
			response, payload = env.request(t, http.MethodDelete,
				fmt.Sprintf("/api/v1/submissions/%d", submissionID), nil, f.studentAccess)
			if response.StatusCode != http.StatusConflict {
				t.Fatalf("cancel a regrade = %d, %#v; want 409", response.StatusCode, payload)
			}
			assertError(t, payload, "not_cancellable")
			if got := readState(t, env, submissionID); got.Status != "QUEUED" {
				t.Fatalf("a refused cancel left %+v; want QUEUED", got)
			}

			// The worker still finds it and the grade comes back.
			workerTookJob(t, env, submissionID)
			gradeLikeAWorker(t, env, submissionID)
			if got := readState(t, env, submissionID); got.Status != "COMPLETED" {
				t.Fatalf("after the regrade = %+v; want COMPLETED", got)
			}
		})
	}
}

// A dashboard that watches a queued submission learns that it was cancelled (docs/openapi.yaml: the
// server closes the stream after a CANCELLED frame).
func TestCancelIsPublished(t *testing.T) {
	env := newTestEnvironment(t)
	f := newRegradeFixture(t, env)
	submissionID := uploadAsStudent(t, env, f, f.assignmentID)
	subscription := env.hub.Subscribe(submissionID)
	defer subscription.Close()

	response, payload := env.request(t, http.MethodDelete,
		fmt.Sprintf("/api/v1/submissions/%d", submissionID), nil, f.studentAccess)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("cancel = %d, %#v", response.StatusCode, payload)
	}
	event, ok := subscription.Next()
	if want := (progress.Event{SubmissionID: submissionID, Status: progress.StatusCancelled}); !ok || event != want {
		t.Fatalf("event after cancel = %+v, %t; want %+v", event, ok, want)
	}
}
