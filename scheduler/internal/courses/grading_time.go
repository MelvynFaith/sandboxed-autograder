package courses

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	// MaxGradingTime is what the test cases of one question may take together. The worker stops a job
	// after half its lease, 15 minutes (worker.DefaultLease), and needs the margin and the TypeScript
	// compile phase from that too. A question over it could never be graded for a slow program: the
	// submission would end FAILED instead of getting its TIMEOUT verdicts.
	MaxGradingTime = 835 * time.Second

	// testCaseOverhead is worker.DefaultTestOverhead: the time a test case may take beyond its timeout.
	testCaseOverhead = 2 * time.Second
)

// GradingTimeError means the test cases of a question could together take longer than MaxGradingTime.
type GradingTimeError struct {
	TestCases int
	TimeoutS  int
}

func (e *GradingTimeError) Error() string {
	return fmt.Sprintf("%d test cases of %d s may take longer than %v", e.TestCases, e.TimeoutS, MaxGradingTime)
}

// MaxTestCases is how many test cases a question with this timeout may have; 0 means the timeout alone
// is too long.
func MaxTestCases(timeoutS int) int {
	return int(MaxGradingTime / (time.Duration(timeoutS)*time.Second + testCaseOverhead))
}

// checkTimeout refuses a timeout that not even one test case fits.
func checkTimeout(timeoutS int) error {
	if MaxTestCases(timeoutS) < 1 {
		return &GradingTimeError{TestCases: 1, TimeoutS: timeoutS}
	}
	return nil
}

// checkGradingTime refuses, with a *GradingTimeError, a question whose test cases do not fit
// MaxGradingTime. Call it in tx after a change that adds a test case or raises the timeout, and only
// then: a question from before this rule may be over it and must stay possible to edit and to shorten.
// The lock makes a second change of the question wait, so that two cannot each see only their own.
func checkGradingTime(ctx context.Context, tx pgx.Tx, questionID int64) error {
	if _, err := tx.Exec(ctx, `SELECT 1 FROM questions WHERE id = $1 FOR NO KEY UPDATE`, questionID); err != nil {
		return fmt.Errorf("lock question for the grading time: %w", err)
	}
	var e GradingTimeError
	if err := tx.QueryRow(ctx, `
		SELECT r.timeout_s, (SELECT count(*) FROM test_cases t WHERE t.question_id = $1 AND NOT t.is_deleted)
		FROM resource_limits r WHERE r.question_id = $1
	`, questionID).Scan(&e.TimeoutS, &e.TestCases); err != nil {
		return fmt.Errorf("read the grading time of question %d: %w", questionID, err)
	}
	if max(e.TestCases, 1) > MaxTestCases(e.TimeoutS) {
		return &e
	}
	return nil
}
