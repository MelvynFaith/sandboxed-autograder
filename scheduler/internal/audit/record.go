package audit

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5/pgconn"
)

// Events written when a lecturer or an administrator changes data (FR-12, US-18). Each row says who
// did it in user_id. The detail is a JSON object with identifiers and names only: it never holds a
// test case's input or expected output, because a hidden test case must not leak through the log.
const (
	EventCourseCreated        = "COURSE_CREATED"
	EventEnrollmentAdded      = "ENROLLMENT_ADDED"
	EventEnrollmentRemoved    = "ENROLLMENT_REMOVED"
	EventEnrollmentsImported  = "ENROLLMENTS_IMPORTED"
	EventAssignmentCreated    = "ASSIGNMENT_CREATED"
	EventAssignmentUpdated    = "ASSIGNMENT_UPDATED"
	EventAssignmentDeleted    = "ASSIGNMENT_DELETED"
	EventResourceLimitChanged = "RESOURCE_LIMIT_CHANGED"
	EventTestCaseCreated      = "TESTCASE_CREATED"
	EventTestCaseUpdated      = "TESTCASE_UPDATED"
	EventTestCaseDeleted      = "TESTCASE_DELETED"
	EventTestCasesImported    = "TESTCASES_IMPORTED"
	EventSubmissionRegraded   = "SUBMISSION_REGRADED"
	EventAssignmentRegraded   = "ASSIGNMENT_REGRADED"
	EventQuestionCreated      = "QUESTION_CREATED"
	EventQuestionUpdated      = "QUESTION_UPDATED"
	EventQuestionDeleted      = "QUESTION_DELETED"
)

// Execer is what Record needs from a pool or a transaction. Pass the transaction of the change being
// recorded, so the row and the change commit or roll back together.
type Execer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// Record appends one row to the audit log. detail is encoded as JSON. submissionID is zero when the
// event belongs to no submission.
func Record(ctx context.Context, db Execer, actorID int64, event string, detail any, submissionID int64) error {
	encoded, err := json.Marshal(detail)
	if err != nil {
		return fmt.Errorf("audit: encode %s detail: %w", event, err)
	}
	var submission *int64
	if submissionID != 0 {
		submission = &submissionID
	}
	if _, err := db.Exec(ctx, `
		INSERT INTO audit_logs (user_id, submission_id, event_type, detail) VALUES ($1, $2, $3, $4)
	`, actorID, submission, event, string(encoded)); err != nil {
		return fmt.Errorf("audit: record %s: %w", event, err)
	}
	return nil
}
