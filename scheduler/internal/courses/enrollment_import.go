package courses

import (
	"context"
	"fmt"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
)

// EnrollmentImportResult is what happened to the e-mail addresses of one CSV import (FR-18).
// Every address falls in exactly one of the four groups. Enrolled and AlreadyEnrolled count
// students, NotFound and NotStudent list the addresses so that the lecturer can correct them.
type EnrollmentImportResult struct {
	Enrolled        int
	AlreadyEnrolled int
	NotFound        []string
	NotStudent      []string
}

// ImportEnrollments enrolls the students with the given (lower-case, distinct) e-mail addresses in
// one course, in one transaction. An address without an account, or with an account that is not a
// STUDENT, is reported and skipped, so one wrong line does not undo the others; a student who is
// enrolled already is counted, so uploading the same file again changes nothing.
func (s *Store) ImportEnrollments(ctx context.Context, courseID int64, emails []string, actorID int64) (EnrollmentImportResult, error) {
	result := EnrollmentImportResult{NotFound: []string{}, NotStudent: []string{}}
	if len(emails) == 0 {
		return result, nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return result, fmt.Errorf("begin enrollment import: %w", err)
	}
	defer tx.Rollback(ctx)

	// FOR SHARE keeps a concurrent role change from turning a student into a lecturer between the
	// check and the insert, like CreateEnrollmentByEmail.
	rows, err := tx.Query(ctx, `
		SELECT id, email, role FROM users WHERE email = ANY($1) ORDER BY email FOR SHARE
	`, emails)
	if err != nil {
		return result, fmt.Errorf("find enrollment import users: %w", err)
	}
	known := make(map[string]struct{}, len(emails))
	students := make([]int64, 0, len(emails))
	for rows.Next() {
		var id int64
		var email, role string
		if err := rows.Scan(&id, &email, &role); err != nil {
			rows.Close()
			return result, fmt.Errorf("scan enrollment import user: %w", err)
		}
		known[email] = struct{}{}
		if role == "STUDENT" {
			students = append(students, id)
		} else {
			result.NotStudent = append(result.NotStudent, email)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return result, fmt.Errorf("read enrollment import users: %w", err)
	}
	for _, email := range emails {
		if _, ok := known[email]; !ok {
			result.NotFound = append(result.NotFound, email)
		}
	}

	if len(students) > 0 {
		tag, err := tx.Exec(ctx, `
			INSERT INTO enrollments (course_id, user_id)
			SELECT $1, unnest($2::bigint[])
			ON CONFLICT (course_id, user_id) DO NOTHING
		`, courseID, students)
		if err != nil {
			return result, fmt.Errorf("import enrollments: %w", err)
		}
		result.Enrolled = int(tag.RowsAffected())
		result.AlreadyEnrolled = len(students) - result.Enrolled
		if result.Enrolled > 0 {
			if err := audit.Record(ctx, tx, actorID, audit.EventEnrollmentsImported, map[string]any{
				"course_id": courseID, "enrolled": result.Enrolled,
				"already_enrolled": result.AlreadyEnrolled,
			}, 0); err != nil {
				return result, err
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return result, fmt.Errorf("commit enrollment import: %w", err)
	}
	return result, nil
}
