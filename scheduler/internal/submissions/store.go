package submissions

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/language"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/ratelimit"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound       = errors.New("submission: not found")
	ErrDeadlinePassed = errors.New("submission: deadline passed")
	// ErrQuestionRequired means the assignment has several questions and the request named none.
	ErrQuestionRequired = errors.New("submission: the assignment has more than one question")

	// ErrLanguageNotAllowed means the question does not allow the language the student chose. The handler
	// checks it before it stores the file; this is the same check made again under a lock, in case the
	// question's languages changed in between.
	ErrLanguageNotAllowed = errors.New("submission: the question does not allow this language")
	// ErrLanguageMismatch means the file does not have the extension of the language it was sent in.
	ErrLanguageMismatch = errors.New("submission: the file is not in the chosen language")
)

type Store struct {
	pool *pgxpool.Pool
}

type Submission struct {
	ID               int64      `json:"id"`
	UserID           int64      `json:"user_id"`
	AssignmentID     int64      `json:"assignment_id"`
	QuestionID       int64      `json:"question_id"`
	QuestionPosition int        `json:"question_position"`
	QuestionTitle    string     `json:"question_title"`
	Language         string     `json:"language"`
	AssignmentTitle  string     `json:"assignment_title"`
	OriginalFilename string     `json:"original_filename"`
	SizeBytes        int        `json:"size_bytes"`
	Status           string     `json:"status"`
	IsLate           bool       `json:"is_late"`
	StaleGrade       bool       `json:"stale_grade"`
	TotalScore       *int       `json:"total_score,omitempty"`
	MaxScore         *int       `json:"max_score,omitempty"`
	SubmittedAt      time.Time  `json:"submitted_at"`
	GradedAt         *time.Time `json:"graded_at,omitempty"`
}

type Page struct {
	Items    []Submission `json:"items"`
	Page     int          `json:"page"`
	PageSize int          `json:"page_size"`
	HasNext  bool         `json:"has_next"`
}

type Report struct {
	SubmissionID int64         `json:"submission_id"`
	TotalScore   *int          `json:"total_score,omitempty"`
	MaxScore     *int          `json:"max_score,omitempty"`
	Results      []ReportEntry `json:"results"`
}

type ReportEntry struct {
	TestCaseID   *int64  `json:"testcase_id,omitempty"`
	ExternalID   *string `json:"external_id,omitempty"`
	IsHidden     bool    `json:"is_hidden"`
	Status       string  `json:"status"`
	Score        int     `json:"score"`
	ActualOutput *string `json:"actual_output,omitempty"`
	ErrorMessage *string `json:"error_message,omitempty"`
	IsTruncated  *bool   `json:"is_truncated,omitempty"`
	ExecTimeMS   int     `json:"exec_time_ms"`
	MemoryKB     int     `json:"memory_kb"`
	MemorySource *string `json:"memory_source,omitempty"`
	Input        *string `json:"input,omitempty"`
	Expected     *string `json:"expected_output,omitempty"`
}

func NewStore(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

// Create stores a submission to a question in the language the student chose. The language must be one the
// question allows, the file must have its extension, and the deadlines of the assignment and the attempt
// limits of its kind are checked in the same transaction (see create).
func (s *Store) Create(
	ctx context.Context,
	userID, questionID int64,
	lang, filename, codePath string,
	sizeBytes int,
	limits ratelimit.Limits,
) (Submission, error) {
	return s.create(ctx, userID, questionID, lang, filename, codePath, sizeBytes, time.Time{}, limits)
}

func (s *Store) CreateAt(
	ctx context.Context,
	userID, questionID int64,
	lang, filename, codePath string,
	sizeBytes int,
	submittedAt time.Time,
	limits ratelimit.Limits,
) (Submission, error) {
	return s.create(ctx, userID, questionID, lang, filename, codePath, sizeBytes, submittedAt, limits)
}

func (s *Store) create(
	ctx context.Context,
	userID, questionID int64,
	lang, filename, codePath string,
	sizeBytes int,
	submittedAt time.Time,
	limits ratelimit.Limits,
) (Submission, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Submission{}, fmt.Errorf("submission: begin create: %w", err)
	}
	defer tx.Rollback(ctx)

	var assignmentID int64
	var title, kind, questionTitle string
	var questionPosition int
	var languages []string
	var deadlineAt, lateUntilAt *time.Time
	var maxAttempts *int
	// FOR SHARE: a lecturer changing the question's languages takes the row for update
	// (courses.Store.UpdateQuestion), so the languages read here are the ones the submission is checked against.
	err = tx.QueryRow(ctx, `
		SELECT a.id, a.title, a.kind, a.deadline_at, a.late_until_at, a.max_attempts, q.languages, q.position, q.title
		FROM questions q
		JOIN assignments a ON a.id = q.assignment_id
		WHERE q.id = $1 AND NOT q.is_deleted AND EXISTS (
			SELECT 1 FROM enrollments e WHERE e.course_id = a.course_id AND e.user_id = $2
		)
		FOR SHARE OF q
	`, questionID, userID).Scan(&assignmentID, &title, &kind, &deadlineAt, &lateUntilAt, &maxAttempts, &languages,
		&questionPosition, &questionTitle)
	if errors.Is(err, pgx.ErrNoRows) {
		return Submission{}, ErrNotFound
	}
	if err != nil {
		return Submission{}, fmt.Errorf("submission: check question access: %w", err)
	}
	if !language.Contains(languages, lang) {
		return Submission{}, ErrLanguageNotAllowed
	}
	if !language.Matches(lang, filename) {
		return Submission{}, ErrLanguageMismatch
	}
	useProvidedTime := !submittedAt.IsZero()
	if !useProvidedTime {
		submittedAt = time.Now().UTC()
	}
	if lateUntilAt != nil && submittedAt.After(*lateUntilAt) {
		return Submission{}, ErrDeadlinePassed
	}
	if err := attemptLimits(limits, kind, maxAttempts).Check(ctx, tx, userID, questionID); err != nil {
		return Submission{}, err
	}
	if !useProvidedTime {
		submittedAt = time.Now().UTC()
	}
	if lateUntilAt != nil && submittedAt.After(*lateUntilAt) {
		return Submission{}, ErrDeadlinePassed
	}
	isLate := deadlineAt != nil && submittedAt.After(*deadlineAt)

	var submission Submission
	err = tx.QueryRow(ctx, `
		INSERT INTO submissions (
			user_id, assignment_id, question_id, language, code_path, original_filename, size_bytes, status,
			is_late, submitted_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, 'QUEUED', $8, $9)
		RETURNING id, user_id, assignment_id, question_id, language, original_filename, size_bytes, status,
			is_late, stale_grade, total_score, max_score, submitted_at, graded_at
	`, userID, assignmentID, questionID, lang, codePath, filename, sizeBytes, isLate, submittedAt).Scan(
		&submission.ID, &submission.UserID, &submission.AssignmentID, &submission.QuestionID, &submission.Language,
		&submission.OriginalFilename, &submission.SizeBytes, &submission.Status, &submission.IsLate,
		&submission.StaleGrade, &submission.TotalScore, &submission.MaxScore, &submission.SubmittedAt,
		&submission.GradedAt,
	)
	if err != nil {
		return Submission{}, fmt.Errorf("submission: insert: %w", err)
	}
	submission.AssignmentTitle = title
	submission.QuestionPosition, submission.QuestionTitle = questionPosition, questionTitle
	if err := tx.Commit(ctx); err != nil {
		return Submission{}, fmt.Errorf("submission: commit create: %w", err)
	}
	return submission, nil
}

// attemptLimits is the FR-14 limits that apply to one question. The per-question quota is the
// administrator's number for a graded assignment, none for a practice assignment (students may try as
// often as they like; the one-at-a-time and minimum-interval rules still hold), and the lecturer's
// max_attempts for a pre-test whatever the administrator's number is.
func attemptLimits(limits ratelimit.Limits, kind string, maxAttempts *int) ratelimit.Limits {
	switch {
	case kind == courses.KindPractice:
		limits.MaxPerAssignment = 0
	case kind == courses.KindPretest && maxAttempts != nil:
		limits.MaxPerAssignment = *maxAttempts
	}
	return limits
}

// Languages returns the languages a question of an assignment the student is enrolled in allows, or
// ErrNotFound.
func (s *Store) Languages(ctx context.Context, userID, questionID int64) ([]string, error) {
	var languages []string
	err := s.pool.QueryRow(ctx, `
		SELECT q.languages FROM questions q
		JOIN assignments a ON a.id = q.assignment_id
		WHERE q.id = $1 AND NOT q.is_deleted AND EXISTS (
			SELECT 1 FROM enrollments e WHERE e.course_id = a.course_id AND e.user_id = $2
		)
	`, questionID, userID).Scan(&languages)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("submission: read question languages: %w", err)
	}
	return languages, nil
}

// SingleQuestion returns the one question of an assignment the student is enrolled in, for a client that
// names only the assignment. It returns ErrQuestionRequired when the assignment has more than one, and
// ErrNotFound when the student may not submit to it.
func (s *Store) SingleQuestion(ctx context.Context, userID, assignmentID int64) (int64, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT q.id FROM questions q
		JOIN assignments a ON a.id = q.assignment_id
		WHERE q.assignment_id = $1 AND NOT q.is_deleted AND EXISTS (
			SELECT 1 FROM enrollments e WHERE e.course_id = a.course_id AND e.user_id = $2
		)
		ORDER BY q.position LIMIT 2
	`, assignmentID, userID)
	if err != nil {
		return 0, fmt.Errorf("submission: list questions: %w", err)
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return 0, fmt.Errorf("submission: scan question: %w", err)
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("submission: question rows: %w", err)
	}
	switch len(ids) {
	case 0:
		return 0, ErrNotFound
	case 1:
		return ids[0], nil
	default:
		return 0, ErrQuestionRequired
	}
}

func (s *Store) DeleteQueued(ctx context.Context, submissionID int64) (bool, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM submissions WHERE id = $1 AND status = 'QUEUED'`, submissionID)
	if err != nil {
		return false, fmt.Errorf("submission: delete queued %d: %w", submissionID, err)
	}
	return tag.RowsAffected() > 0, nil
}

func (s *Store) ListByUser(ctx context.Context, userID, assignmentID int64, page, pageSize int) (Page, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT s.id, s.user_id, s.assignment_id, s.question_id, s.language, s.original_filename, s.size_bytes,
			s.status, s.is_late, s.stale_grade, s.total_score, s.max_score, s.submitted_at, s.graded_at, a.title,
			q.position, q.title
		FROM submissions s
		JOIN assignments a ON a.id = s.assignment_id
		JOIN questions q ON q.id = s.question_id
		WHERE s.user_id = $1 AND ($2 = 0 OR s.assignment_id = $2)
		ORDER BY s.submitted_at DESC, s.id DESC LIMIT $3 OFFSET $4
	`, userID, assignmentID, pageSize+1, (page-1)*pageSize)
	if err != nil {
		return Page{}, fmt.Errorf("submission: list: %w", err)
	}
	defer rows.Close()

	items := make([]Submission, 0, pageSize+1)
	for rows.Next() {
		var submission Submission
		if err := rows.Scan(
			&submission.ID, &submission.UserID, &submission.AssignmentID, &submission.QuestionID, &submission.Language,
			&submission.OriginalFilename, &submission.SizeBytes, &submission.Status, &submission.IsLate, &submission.StaleGrade,
			&submission.TotalScore, &submission.MaxScore, &submission.SubmittedAt, &submission.GradedAt,
			&submission.AssignmentTitle, &submission.QuestionPosition, &submission.QuestionTitle,
		); err != nil {
			return Page{}, fmt.Errorf("submission: scan list row: %w", err)
		}
		items = append(items, submission)
	}
	if err := rows.Err(); err != nil {
		return Page{}, fmt.Errorf("submission: list rows: %w", err)
	}
	hasNext := len(items) > pageSize
	if hasNext {
		items = items[:pageSize]
	}
	return Page{Items: items, Page: page, PageSize: pageSize, HasNext: hasNext}, nil
}

func (s *Store) GetVisible(ctx context.Context, submissionID, userID int64, role string) (Submission, bool, error) {
	var submission Submission
	var canSeeHidden bool
	err := s.pool.QueryRow(ctx, `
		SELECT s.id, s.user_id, s.assignment_id, s.question_id, s.language, s.original_filename, s.size_bytes,
			s.status, s.is_late, s.stale_grade, s.total_score, s.max_score, s.submitted_at, s.graded_at, a.title,
			q.position, q.title,
			($3 = 'ADMIN' OR ($3 = 'LECTURER' AND c.lecturer_id = $2))
		FROM submissions s
		JOIN assignments a ON a.id = s.assignment_id
		JOIN questions q ON q.id = s.question_id
		JOIN courses c ON c.id = a.course_id
		WHERE s.id = $1 AND (
			s.user_id = $2 OR $3 = 'ADMIN' OR ($3 = 'LECTURER' AND c.lecturer_id = $2)
		)
	`, submissionID, userID, role).Scan(
		&submission.ID, &submission.UserID, &submission.AssignmentID, &submission.QuestionID, &submission.Language,
		&submission.OriginalFilename, &submission.SizeBytes, &submission.Status, &submission.IsLate, &submission.StaleGrade,
		&submission.TotalScore, &submission.MaxScore, &submission.SubmittedAt, &submission.GradedAt,
		&submission.AssignmentTitle, &submission.QuestionPosition, &submission.QuestionTitle, &canSeeHidden,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Submission{}, false, ErrNotFound
	}
	if err != nil {
		return Submission{}, false, fmt.Errorf("submission: get visible %d: %w", submissionID, err)
	}
	return submission, canSeeHidden, nil
}

func (s *Store) Report(ctx context.Context, submission Submission, canSeeHidden bool) (Report, error) {
	report := Report{
		SubmissionID: submission.ID,
		TotalScore:   submission.TotalScore,
		MaxScore:     submission.MaxScore,
		Results:      make([]ReportEntry, 0),
	}
	rows, err := s.pool.Query(ctx, `
		SELECT r.testcase_id, tc.external_id, tc.is_hidden, r.status, r.score, r.actual_output,
			r.error_message, r.is_truncated, r.exec_time_ms, r.memory_kb, r.memory_source,
			tc.input, tc.expected_output
		FROM results r
		JOIN test_cases tc ON tc.id = r.testcase_id
		WHERE r.submission_id = $1
		ORDER BY tc.id
	`, submission.ID)
	if err != nil {
		return Report{}, fmt.Errorf("submission: read report %d: %w", submission.ID, err)
	}
	defer rows.Close()

	for rows.Next() {
		var testcaseID int64
		var externalID string
		var hidden bool
		var entry ReportEntry
		var actualOutput, errorMessage *string
		var input, expected string
		var isTruncated bool
		var memorySource string
		if err := rows.Scan(
			&testcaseID, &externalID, &hidden, &entry.Status, &entry.Score, &actualOutput,
			&errorMessage, &isTruncated, &entry.ExecTimeMS, &entry.MemoryKB, &memorySource,
			&input, &expected,
		); err != nil {
			return Report{}, fmt.Errorf("submission: scan report row: %w", err)
		}
		entry.IsHidden = hidden
		entry.MemorySource = &memorySource
		if !canSeeHidden && hidden {
			report.Results = append(report.Results, entry)
			continue
		}
		entry.TestCaseID = &testcaseID
		entry.ExternalID = &externalID
		entry.ActualOutput = actualOutput
		entry.ErrorMessage = errorMessage
		entry.IsTruncated = &isTruncated
		entry.Input = &input
		entry.Expected = &expected
		report.Results = append(report.Results, entry)
	}
	if err := rows.Err(); err != nil {
		return Report{}, fmt.Errorf("submission: report rows: %w", err)
	}
	return report, nil
}
