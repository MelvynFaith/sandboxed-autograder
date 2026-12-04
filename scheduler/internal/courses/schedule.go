package courses

import (
	"errors"
	"time"
)

// What an assignment is for. Only a graded assignment counts toward the grade. A practice assignment
// (latihan) takes as many attempts as a student wants; a pre-test takes at most MaxAttempts.
const (
	KindGraded   = "GRADED"
	KindPractice = "PRACTICE"
	KindPretest  = "PRETEST"
)

// MaxAttemptsLimit is the largest number of attempts a pre-test may allow; the database enforces it too.
const MaxAttemptsLimit = 1000

// ErrInvalidSchedule means the kind, the deadlines and the attempt limit of an assignment do not fit
// together: Schedule.Validate lists the rules.
var ErrInvalidSchedule = errors.New("invalid assignment schedule")

// Schedule is when an assignment takes submissions, how many, and whether its grade counts.
type Schedule struct {
	Kind string
	// DeadlineAt and LateUntilAt are both set or both nil. Nil means always open, which only a practice
	// assignment or a pre-test may be.
	DeadlineAt  *time.Time
	LateUntilAt *time.Time
	// MaxAttempts is set for a pre-test (1 to MaxAttemptsLimit) and nil for every other kind.
	MaxAttempts *int
}

// Validate returns ErrInvalidSchedule unless the kind is known, a graded assignment has deadlines, the
// deadlines come together with the late period ending no earlier than the deadline, and only a pre-test
// has an attempt limit, within 1 and MaxAttemptsLimit.
func (s Schedule) Validate() error {
	switch s.Kind {
	case KindGraded, KindPractice, KindPretest:
	default:
		return ErrInvalidSchedule
	}
	if (s.DeadlineAt == nil) != (s.LateUntilAt == nil) {
		return ErrInvalidSchedule
	}
	if s.DeadlineAt == nil && s.Kind == KindGraded {
		return ErrInvalidSchedule
	}
	if s.DeadlineAt != nil && s.LateUntilAt.Before(*s.DeadlineAt) {
		return ErrInvalidSchedule
	}
	if (s.Kind == KindPretest) != (s.MaxAttempts != nil) {
		return ErrInvalidSchedule
	}
	if s.MaxAttempts != nil && (*s.MaxAttempts < 1 || *s.MaxAttempts > MaxAttemptsLimit) {
		return ErrInvalidSchedule
	}
	return nil
}
