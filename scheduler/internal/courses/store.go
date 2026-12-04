package courses

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
)

var (
	ErrUserNotFound           = errors.New("user not found")
	ErrNotStudent             = errors.New("user is not a student")
	ErrNotLecturer            = errors.New("user is not a lecturer")
	ErrLecturerRequired       = errors.New("course lecturer is required")
	ErrCourseLecturerMismatch = errors.New("lecturer cannot assign a course to another user")
)

type Store struct {
	pool *pgxpool.Pool
}

type Course struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	Code       string `json:"code"`
	Term       string `json:"term"`
	LecturerID int64  `json:"lecturer_id"`
}

type CoursePage struct {
	Items    []Course `json:"items"`
	Page     int      `json:"page"`
	PageSize int      `json:"page_size"`
	HasNext  bool     `json:"has_next"`
}

type Enrollment struct {
	ID         int64     `json:"id"`
	CourseID   int64     `json:"course_id"`
	UserID     int64     `json:"user_id"`
	Name       string    `json:"name"`
	Email      string    `json:"email"`
	EnrolledAt time.Time `json:"enrolled_at"`
}

type EnrollmentPage struct {
	Items    []Enrollment `json:"items"`
	Page     int          `json:"page"`
	PageSize int          `json:"page_size"`
	HasNext  bool         `json:"has_next"`
}

type Assignment struct {
	ID          int64  `json:"id"`
	CourseID    int64  `json:"course_id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	// Kind is KindGraded, KindPractice or KindPretest. Only a graded assignment counts toward the grade.
	Kind string `json:"kind"`
	// DeadlineAt and LateUntilAt are null for a practice assignment or a pre-test that is always open.
	DeadlineAt  *time.Time `json:"deadline_at"`
	LateUntilAt *time.Time `json:"late_until_at"`
	// MaxAttempts is the number of submissions a student may make to a question of a pre-test; null for
	// every other kind.
	MaxAttempts *int `json:"max_attempts"`
	// QuestionCount is the number of questions that are not deleted.
	QuestionCount int `json:"question_count"`
}

type AssignmentPage struct {
	Items    []Assignment `json:"items"`
	Page     int          `json:"page"`
	PageSize int          `json:"page_size"`
	HasNext  bool         `json:"has_next"`
}

type ResourceLimit struct {
	QuestionID     int64 `json:"question_id"`
	CPUTimeMS      int   `json:"cpu_time_ms"`
	MemoryMB       int   `json:"memory_mb"`
	MaxProcesses   int   `json:"max_processes"`
	TimeoutS       int   `json:"timeout_s"`
	MaxOutputBytes int   `json:"max_output_bytes"`
	TmpfsSizeMB    int   `json:"tmpfs_size_mb"`
}

type TestCase struct {
	ID             int64  `json:"id"`
	QuestionID     int64  `json:"question_id"`
	ExternalID     string `json:"external_id"`
	Input          string `json:"input"`
	ExpectedOutput string `json:"expected_output"`
	Weight         int    `json:"weight"`
	IsHidden       bool   `json:"is_hidden"`
	MatchMode      string `json:"match_mode"`
}

type TestCasePage struct {
	Items    []TestCase `json:"items"`
	Page     int        `json:"page"`
	PageSize int        `json:"page_size"`
	HasNext  bool       `json:"has_next"`
}

func NewStore(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

func (s *Store) CreateCourse(ctx context.Context, name, code, term, role string, actorID int64, lecturerEmail string) (Course, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Course{}, fmt.Errorf("begin create course: %w", err)
	}
	defer tx.Rollback(ctx)

	var lecturerID int64
	switch role {
	case "LECTURER":
		var actorEmail string
		err = tx.QueryRow(ctx, `
			SELECT id, email FROM users WHERE id = $1 AND role = 'LECTURER' FOR SHARE
		`, actorID).Scan(&lecturerID, &actorEmail)
		if errors.Is(err, pgx.ErrNoRows) {
			return Course{}, ErrNotLecturer
		}
		if err != nil {
			return Course{}, fmt.Errorf("verify course lecturer: %w", err)
		}
		if lecturerEmail != "" && !strings.EqualFold(lecturerEmail, actorEmail) {
			return Course{}, ErrCourseLecturerMismatch
		}
	case "ADMIN":
		if lecturerEmail == "" {
			return Course{}, ErrLecturerRequired
		}
		var lecturerRole string
		err = tx.QueryRow(ctx, `
			SELECT id, role FROM users WHERE email = $1 FOR SHARE
		`, lecturerEmail).Scan(&lecturerID, &lecturerRole)
		if errors.Is(err, pgx.ErrNoRows) {
			return Course{}, ErrUserNotFound
		}
		if err != nil {
			return Course{}, fmt.Errorf("find course lecturer: %w", err)
		}
		if lecturerRole != "LECTURER" {
			return Course{}, ErrNotLecturer
		}
	default:
		return Course{}, fmt.Errorf("create course: unsupported creator role %q", role)
	}

	var course Course
	err = tx.QueryRow(ctx, `
		INSERT INTO courses (name, code, lecturer_id, term)
		VALUES ($1, $2, $3, $4)
		RETURNING id, name, code, term, lecturer_id
	`, name, code, lecturerID, term).Scan(
		&course.ID, &course.Name, &course.Code, &course.Term, &course.LecturerID,
	)
	if err != nil {
		return Course{}, fmt.Errorf("create course: %w", err)
	}
	if err := audit.Record(ctx, tx, actorID, audit.EventCourseCreated, map[string]any{
		"course_id": course.ID, "name": course.Name, "lecturer_id": course.LecturerID,
	}, 0); err != nil {
		return Course{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Course{}, fmt.Errorf("commit create course: %w", err)
	}
	return course, nil
}

func (s *Store) ListCourses(ctx context.Context, role string, userID int64, page, pageSize int) (CoursePage, error) {
	var query string
	var args []any
	switch role {
	case "STUDENT":
		query = `
			SELECT c.id, c.name, c.code, c.term, c.lecturer_id
			FROM courses c
			WHERE EXISTS (
				SELECT 1 FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $1
			)
			ORDER BY c.id
			LIMIT $2 OFFSET $3
		`
		args = []any{userID, pageSize + 1, (page - 1) * pageSize}
	case "LECTURER":
		query = `
			SELECT c.id, c.name, c.code, c.term, c.lecturer_id
			FROM courses c
			JOIN users u ON u.id = c.lecturer_id AND u.role = 'LECTURER'
			WHERE c.lecturer_id = $1
			ORDER BY c.id
			LIMIT $2 OFFSET $3
		`
		args = []any{userID, pageSize + 1, (page - 1) * pageSize}
	case "ADMIN":
		query = `
			SELECT id, name, code, term, lecturer_id
			FROM courses
			ORDER BY id
			LIMIT $1 OFFSET $2
		`
		args = []any{pageSize + 1, (page - 1) * pageSize}
	default:
		return CoursePage{}, fmt.Errorf("list courses: unsupported role %q", role)
	}

	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return CoursePage{}, fmt.Errorf("list courses: %w", err)
	}
	defer rows.Close()

	items := make([]Course, 0, pageSize+1)
	for rows.Next() {
		var course Course
		if err := rows.Scan(&course.ID, &course.Name, &course.Code, &course.Term, &course.LecturerID); err != nil {
			return CoursePage{}, fmt.Errorf("scan course: %w", err)
		}
		items = append(items, course)
	}
	if err := rows.Err(); err != nil {
		return CoursePage{}, fmt.Errorf("list courses rows: %w", err)
	}
	hasNext := len(items) > pageSize
	if hasNext {
		items = items[:pageSize]
	}
	return CoursePage{Items: items, Page: page, PageSize: pageSize, HasNext: hasNext}, nil
}

func (s *Store) CanManageCourse(ctx context.Context, courseID, userID int64, role string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM courses c
			WHERE c.id = $1 AND ($2 = 'ADMIN' OR ($2 = 'LECTURER' AND c.lecturer_id = $3))
		)
	`, courseID, role, userID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check course management access: %w", err)
	}
	return allowed, nil
}

func (s *Store) CanViewAssignments(ctx context.Context, courseID, userID int64, role string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1
			FROM courses c
			WHERE c.id = $1 AND (
				$2 = 'ADMIN'
				OR ($2 = 'LECTURER' AND c.lecturer_id = $3)
				OR ($2 = 'STUDENT' AND EXISTS (
					SELECT 1 FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $3
				))
			)
		)
	`, courseID, role, userID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check course assignment access: %w", err)
	}
	return allowed, nil
}

func (s *Store) CreateEnrollmentByEmail(ctx context.Context, courseID int64, email string, actorID int64) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin course enrollment: %w", err)
	}
	defer tx.Rollback(ctx)

	var userID int64
	var role string
	err = tx.QueryRow(ctx, `
		SELECT id, role FROM users WHERE email = $1 FOR SHARE
	`, email).Scan(&userID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrUserNotFound
	}
	if err != nil {
		return fmt.Errorf("get enrollment user by email: %w", err)
	}
	if role != "STUDENT" {
		return ErrNotStudent
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO enrollments (course_id, user_id) VALUES ($1, $2)
	`, courseID, userID); err != nil {
		return fmt.Errorf("create enrollment: %w", err)
	}
	if err := audit.Record(ctx, tx, actorID, audit.EventEnrollmentAdded, map[string]any{
		"course_id": courseID, "user_id": userID,
	}, 0); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit course enrollment: %w", err)
	}
	return nil
}

func (s *Store) ListEnrollments(ctx context.Context, courseID int64, page, pageSize int) (EnrollmentPage, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT e.id, e.course_id, e.user_id, u.name, u.email, e.enrolled_at
		FROM enrollments e
		JOIN users u ON u.id = e.user_id
		WHERE e.course_id = $1
		ORDER BY e.user_id
		LIMIT $2 OFFSET $3
	`, courseID, pageSize+1, (page-1)*pageSize)
	if err != nil {
		return EnrollmentPage{}, fmt.Errorf("list enrollments: %w", err)
	}
	defer rows.Close()

	items := make([]Enrollment, 0, pageSize+1)
	for rows.Next() {
		var enrollment Enrollment
		if err := rows.Scan(
			&enrollment.ID, &enrollment.CourseID, &enrollment.UserID,
			&enrollment.Name, &enrollment.Email, &enrollment.EnrolledAt,
		); err != nil {
			return EnrollmentPage{}, fmt.Errorf("scan enrollment: %w", err)
		}
		items = append(items, enrollment)
	}
	if err := rows.Err(); err != nil {
		return EnrollmentPage{}, fmt.Errorf("list enrollment rows: %w", err)
	}
	hasNext := len(items) > pageSize
	if hasNext {
		items = items[:pageSize]
	}
	return EnrollmentPage{Items: items, Page: page, PageSize: pageSize, HasNext: hasNext}, nil
}

func (s *Store) DeleteEnrollment(ctx context.Context, courseID, userID, actorID int64) (bool, error) {
	deleted := false
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			DELETE FROM enrollments WHERE course_id = $1 AND user_id = $2
		`, courseID, userID)
		if err != nil {
			return fmt.Errorf("delete enrollment: %w", err)
		}
		if tag.RowsAffected() == 0 {
			return nil
		}
		deleted = true
		return audit.Record(ctx, tx, actorID, audit.EventEnrollmentRemoved, map[string]any{
			"course_id": courseID, "user_id": userID,
		}, 0)
	})
	if err != nil {
		return false, err
	}
	return deleted, nil
}

func (s *Store) ListAssignments(ctx context.Context, courseID int64, page, pageSize int) (AssignmentPage, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, course_id, title, description, kind, deadline_at, late_until_at, max_attempts,
			(SELECT count(*) FROM questions q WHERE q.assignment_id = assignments.id AND NOT q.is_deleted)
		FROM assignments
		WHERE course_id = $1
		ORDER BY id
		LIMIT $2 OFFSET $3
	`, courseID, pageSize+1, (page-1)*pageSize)
	if err != nil {
		return AssignmentPage{}, fmt.Errorf("list course assignments: %w", err)
	}
	defer rows.Close()

	items := make([]Assignment, 0, pageSize+1)
	for rows.Next() {
		var assignment Assignment
		if err := rows.Scan(
			&assignment.ID, &assignment.CourseID, &assignment.Title, &assignment.Description,
			&assignment.Kind, &assignment.DeadlineAt, &assignment.LateUntilAt, &assignment.MaxAttempts,
			&assignment.QuestionCount,
		); err != nil {
			return AssignmentPage{}, fmt.Errorf("scan course assignment: %w", err)
		}
		items = append(items, assignment)
	}
	if err := rows.Err(); err != nil {
		return AssignmentPage{}, fmt.Errorf("list course assignment rows: %w", err)
	}
	hasNext := len(items) > pageSize
	if hasNext {
		items = items[:pageSize]
	}
	return AssignmentPage{Items: items, Page: page, PageSize: pageSize, HasNext: hasNext}, nil
}

// CreateAssignment stores an assignment and its first question in one transaction. The question takes
// the assignment's title and description and gets the language, code rules and resource limit given here;
// a lecturer adds more questions afterwards (CreateQuestion).
func (s *Store) CreateAssignment(ctx context.Context, courseID int64, title, description string, schedule Schedule, lang string, rules CodeRules, limit ResourceLimit, actorID int64) (Assignment, error) {
	if err := schedule.Validate(); err != nil {
		return Assignment{}, err
	}
	if err := CheckRulesForLanguage(lang, rules); err != nil {
		return Assignment{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Assignment{}, fmt.Errorf("begin create assignment: %w", err)
	}
	defer tx.Rollback(ctx)

	var assignment Assignment
	err = tx.QueryRow(ctx, `
		INSERT INTO assignments (course_id, title, description, kind, deadline_at, late_until_at, max_attempts)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id, course_id, title, description, kind, deadline_at, late_until_at, max_attempts
	`, courseID, title, description, schedule.Kind, schedule.DeadlineAt, schedule.LateUntilAt, schedule.MaxAttempts,
	).Scan(
		&assignment.ID, &assignment.CourseID, &assignment.Title, &assignment.Description,
		&assignment.Kind, &assignment.DeadlineAt, &assignment.LateUntilAt, &assignment.MaxAttempts,
	)
	if err != nil {
		return Assignment{}, fmt.Errorf("create assignment: %w", err)
	}
	question, err := insertQuestion(ctx, tx, Question{
		AssignmentID: assignment.ID, Title: title, Description: description, Language: lang, CodeRules: rules,
	}, 1)
	if err != nil {
		return Assignment{}, err
	}
	assignment.QuestionCount = 1
	limit.QuestionID = question.ID
	if err := insertResourceLimit(ctx, tx, limit); err != nil {
		return Assignment{}, err
	}
	if err := audit.Record(ctx, tx, actorID, audit.EventAssignmentCreated, map[string]any{
		"assignment_id": assignment.ID, "course_id": courseID, "title": title, "kind": schedule.Kind,
		"question_id": question.ID,
	}, 0); err != nil {
		return Assignment{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Assignment{}, fmt.Errorf("commit create assignment: %w", err)
	}
	return assignment, nil
}

func (s *Store) AssignmentByID(ctx context.Context, assignmentID int64) (Assignment, error) {
	var assignment Assignment
	err := s.pool.QueryRow(ctx, `
		SELECT id, course_id, title, description, kind, deadline_at, late_until_at, max_attempts,
			(SELECT count(*) FROM questions q WHERE q.assignment_id = assignments.id AND NOT q.is_deleted)
		FROM assignments WHERE id = $1
	`, assignmentID).Scan(
		&assignment.ID, &assignment.CourseID, &assignment.Title, &assignment.Description,
		&assignment.Kind, &assignment.DeadlineAt, &assignment.LateUntilAt, &assignment.MaxAttempts,
		&assignment.QuestionCount,
	)
	if err != nil {
		return Assignment{}, fmt.Errorf("get assignment: %w", err)
	}
	return assignment, nil
}

func (s *Store) ListVisibleAssignments(ctx context.Context, role string, userID int64, page, pageSize int) (AssignmentPage, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT a.id, a.course_id, a.title, a.description, a.kind, a.deadline_at, a.late_until_at, a.max_attempts,
			(SELECT count(*) FROM questions q WHERE q.assignment_id = a.id AND NOT q.is_deleted)
		FROM assignments a
		JOIN courses c ON c.id = a.course_id
		WHERE $1 = 'ADMIN'
			OR ($1 = 'LECTURER' AND c.lecturer_id = $2)
			OR ($1 = 'STUDENT' AND EXISTS (
				SELECT 1 FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $2
			))
		ORDER BY a.id
		LIMIT $3 OFFSET $4
	`, role, userID, pageSize+1, (page-1)*pageSize)
	if err != nil {
		return AssignmentPage{}, fmt.Errorf("list visible assignments: %w", err)
	}
	defer rows.Close()

	items := make([]Assignment, 0, pageSize+1)
	for rows.Next() {
		var assignment Assignment
		if err := rows.Scan(
			&assignment.ID, &assignment.CourseID, &assignment.Title, &assignment.Description,
			&assignment.Kind, &assignment.DeadlineAt, &assignment.LateUntilAt, &assignment.MaxAttempts,
			&assignment.QuestionCount,
		); err != nil {
			return AssignmentPage{}, fmt.Errorf("scan visible assignment: %w", err)
		}
		items = append(items, assignment)
	}
	if err := rows.Err(); err != nil {
		return AssignmentPage{}, fmt.Errorf("list visible assignment rows: %w", err)
	}
	hasNext := len(items) > pageSize
	if hasNext {
		items = items[:pageSize]
	}
	return AssignmentPage{Items: items, Page: page, PageSize: pageSize, HasNext: hasNext}, nil
}

// UpdateAssignment replaces the editable fields. A nil rules leaves the code rules as they are, so a
// client that does not know the field cannot clear them by accident; a nil lang does the same for the
// language. It returns false when the assignment does not exist.
//
// The language can change only while the assignment has no submission (ErrLanguageLocked), because a
// submission is a source file in the language the assignment had when it was made. The row is locked
// first, and a submission takes a shared lock on it when it is created, so the two cannot interleave.
// Code rules exist for Python only (ErrCodeRulesNotSupported).
// UpdateAssignment changes the title, description and schedule of an assignment. Its questions, their
// languages and code rules, and their resource limits are changed with the question functions. It returns
// false when the assignment does not exist.
func (s *Store) UpdateAssignment(ctx context.Context, assignmentID int64, title, description string, schedule Schedule, actorID int64) (bool, error) {
	if err := schedule.Validate(); err != nil {
		return false, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, fmt.Errorf("begin update assignment: %w", err)
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, `
		UPDATE assignments
		SET title = $2, description = $3, kind = $4, deadline_at = $5, late_until_at = $6, max_attempts = $7,
			updated_at = now()
		WHERE id = $1
	`, assignmentID, title, description, schedule.Kind, schedule.DeadlineAt, schedule.LateUntilAt, schedule.MaxAttempts)
	if err != nil {
		return false, fmt.Errorf("update assignment: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return false, nil
	}
	if err := audit.Record(ctx, tx, actorID, audit.EventAssignmentUpdated, map[string]any{
		"assignment_id": assignmentID, "title": title, "kind": schedule.Kind,
	}, 0); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("commit update assignment: %w", err)
	}
	return true, nil
}

func (s *Store) DeleteAssignment(ctx context.Context, assignmentID, actorID int64) (bool, error) {
	deleted := false
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var title string
		err := tx.QueryRow(ctx, `DELETE FROM assignments WHERE id = $1 RETURNING title`, assignmentID).Scan(&title)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("delete assignment: %w", err)
		}
		deleted = true
		return audit.Record(ctx, tx, actorID, audit.EventAssignmentDeleted, map[string]any{
			"assignment_id": assignmentID, "title": title,
		}, 0)
	})
	if err != nil {
		return false, err
	}
	return deleted, nil
}

func (s *Store) CanAccessAssignment(ctx context.Context, assignmentID, userID int64, role string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1
			FROM assignments a
			JOIN courses c ON c.id = a.course_id
			WHERE a.id = $1 AND (
				$2 = 'ADMIN'
				OR ($2 = 'LECTURER' AND c.lecturer_id = $3)
				OR ($2 = 'STUDENT' AND EXISTS (
					SELECT 1 FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $3
				))
			)
		)
	`, assignmentID, role, userID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check assignment access: %w", err)
	}
	return allowed, nil
}

func (s *Store) CanManageAssignment(ctx context.Context, assignmentID, userID int64, role string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM assignments a
			JOIN courses c ON c.id = a.course_id
			WHERE a.id = $1 AND ($2 = 'ADMIN' OR ($2 = 'LECTURER' AND c.lecturer_id = $3))
		)
	`, assignmentID, role, userID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check assignment management access: %w", err)
	}
	return allowed, nil
}
