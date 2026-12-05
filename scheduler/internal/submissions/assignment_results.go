package submissions

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
)

// AssignmentResult is one row of an assignment's grade recap (FR-11): an enrolled user, how many
// submissions they made, their newest submission, and for every live question the best graded
// submission to it. The assignment score is the sum of those best submissions: a question the user
// has not had graded adds nothing, and TotalScore is nil while no question is graded.
type AssignmentResult struct {
	UserID           int64            `json:"user_id"`
	Name             string           `json:"name"`
	Email            string           `json:"email"`
	SubmissionCount  int              `json:"submission_count"`
	LatestSubmission *RecapSubmission `json:"latest_submission"`
	TotalScore       *int             `json:"total_score"`
	MaxScore         *int             `json:"max_score"`
	Questions        []QuestionResult `json:"questions"`
}

// QuestionResult is the recap cell of one question for one user, in the order of the page's Questions.
type QuestionResult struct {
	QuestionID     int64            `json:"question_id"`
	BestSubmission *RecapSubmission `json:"best_submission"`
}

// QuestionColumn is one question of the recap: a column of the table and of the CSV export.
type QuestionColumn struct {
	ID       int64  `json:"id"`
	Position int    `json:"position"`
	Title    string `json:"title"`
}

// RecapSubmission is one submission as the recap shows it. Cancelled submissions are never graded,
// so they are neither the latest one nor counted in SubmissionCount.
type RecapSubmission struct {
	ID          int64     `json:"id"`
	Status      string    `json:"status"`
	TotalScore  *int      `json:"total_score,omitempty"`
	MaxScore    *int      `json:"max_score,omitempty"`
	IsLate      bool      `json:"is_late"`
	StaleGrade  bool      `json:"stale_grade"`
	SubmittedAt time.Time `json:"submitted_at"`
}

type AssignmentResultPage struct {
	AssignmentID    int64  `json:"assignment_id"`
	AssignmentTitle string `json:"assignment_title"`
	// Kind is GRADED, PRACTICE or PRETEST. Only a GRADED assignment has scores in its recap; the others
	// list the submissions without totals, so practice and pre-test attempts never add to a grade.
	Kind      string             `json:"kind"`
	Questions []QuestionColumn   `json:"questions"`
	Items     []AssignmentResult `json:"items"`
	Page      int                `json:"page"`
	PageSize  int                `json:"page_size"`
	HasNext   bool               `json:"has_next"`
}

// AssignmentResults returns one page of the recap of an assignment, one item per enrollment of its
// course ordered by name and then user id, including users who never submitted.
func (s *Store) AssignmentResults(ctx context.Context, assignmentID int64, page, pageSize int) (AssignmentResultPage, error) {
	title, kind, err := s.assignmentHeader(ctx, assignmentID)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	columns, err := s.liveQuestions(ctx, assignmentID)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	limit := pageSize + 1
	users, err := s.recapUsers(ctx, assignmentID, &limit, (page-1)*pageSize)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	hasNext := len(users) > pageSize
	if hasNext {
		users = users[:pageSize]
	}
	items, err := s.recapRows(ctx, assignmentID, columns, users, kind == courses.KindGraded)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	return AssignmentResultPage{
		AssignmentID: assignmentID, AssignmentTitle: title, Kind: kind, Questions: columns,
		Items: items, Page: page, PageSize: pageSize, HasNext: hasNext,
	}, nil
}

// AllAssignmentResults returns the whole recap, in the same order as AssignmentResults, for the CSV
// export. A class has up to 100 students (SRS 2.5), so the rows fit in memory, and a database error can
// still be answered with a proper status instead of a truncated file.
func (s *Store) AllAssignmentResults(ctx context.Context, assignmentID int64) (AssignmentResultPage, error) {
	title, kind, err := s.assignmentHeader(ctx, assignmentID)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	columns, err := s.liveQuestions(ctx, assignmentID)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	users, err := s.recapUsers(ctx, assignmentID, nil, 0)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	items, err := s.recapRows(ctx, assignmentID, columns, users, kind == courses.KindGraded)
	if err != nil {
		return AssignmentResultPage{}, err
	}
	return AssignmentResultPage{
		AssignmentID: assignmentID, AssignmentTitle: title, Kind: kind, Questions: columns,
		Items: items, Page: 1, PageSize: len(items),
	}, nil
}

func (s *Store) assignmentHeader(ctx context.Context, assignmentID int64) (title, kind string, err error) {
	err = s.pool.QueryRow(ctx, `SELECT title, kind FROM assignments WHERE id = $1`, assignmentID).Scan(&title, &kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", ErrNotFound
	}
	if err != nil {
		return "", "", fmt.Errorf("submission: get assignment %d header: %w", assignmentID, err)
	}
	return title, kind, nil
}

// liveQuestions returns the questions the recap has a column for: every question that is not deleted,
// in position order. A deleted question keeps its grades but no longer counts toward the score.
func (s *Store) liveQuestions(ctx context.Context, assignmentID int64) ([]QuestionColumn, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, position, title FROM questions
		WHERE assignment_id = $1 AND NOT is_deleted
		ORDER BY position`, assignmentID)
	if err != nil {
		return nil, fmt.Errorf("submission: list assignment %d questions: %w", assignmentID, err)
	}
	defer rows.Close()
	columns := make([]QuestionColumn, 0)
	for rows.Next() {
		var c QuestionColumn
		if err := rows.Scan(&c.ID, &c.Position, &c.Title); err != nil {
			return nil, fmt.Errorf("submission: scan question column: %w", err)
		}
		columns = append(columns, c)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("submission: question column rows: %w", err)
	}
	return columns, nil
}

// recapUser is an enrolled user of the recap, before their submissions are read.
type recapUser struct {
	id          int64
	name, email string
}

// recapUsers reads the enrolled users of the assignment's course in recap order. A nil limit reads all
// of them (LIMIT NULL is LIMIT ALL).
func (s *Store) recapUsers(ctx context.Context, assignmentID int64, limit *int, offset int) ([]recapUser, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT u.id, u.name, u.email
		FROM assignments a
		JOIN enrollments e ON e.course_id = a.course_id
		JOIN users u ON u.id = e.user_id
		WHERE a.id = $1
		ORDER BY u.name, u.id
		LIMIT $2 OFFSET $3`, assignmentID, limit, offset)
	if err != nil {
		return nil, fmt.Errorf("submission: list assignment %d students: %w", assignmentID, err)
	}
	defer rows.Close()
	users := make([]recapUser, 0)
	for rows.Next() {
		var u recapUser
		if err := rows.Scan(&u.id, &u.name, &u.email); err != nil {
			return nil, fmt.Errorf("submission: scan assignment student: %w", err)
		}
		users = append(users, u)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("submission: assignment student rows: %w", err)
	}
	return users, nil
}

// recapRows fills the recap rows of the given users: their submission counts, their newest submission,
// the best graded submission of each live question (highest total_score, the newer one on a tie), and
// the totals. Three set-based queries serve the whole page, whatever its size. A user has at most 30
// submissions per question (FR-14), so the per-question ordering stays cheap.
func (s *Store) recapRows(ctx context.Context, assignmentID int64, columns []QuestionColumn, users []recapUser, graded bool) ([]AssignmentResult, error) {
	items := make([]AssignmentResult, len(users))
	index := make(map[int64]int, len(users))
	ids := make([]int64, len(users))
	for i, u := range users {
		ids[i] = u.id
		index[u.id] = i
		items[i] = AssignmentResult{UserID: u.id, Name: u.name, Email: u.email, Questions: make([]QuestionResult, len(columns))}
		for j, c := range columns {
			items[i].Questions[j].QuestionID = c.ID
		}
	}
	if len(users) == 0 {
		return items, nil
	}

	counts, err := s.pool.Query(ctx, `
		SELECT user_id, count(*) FROM submissions
		WHERE assignment_id = $1 AND user_id = ANY($2) AND status <> 'CANCELLED'
		GROUP BY user_id`, assignmentID, ids)
	if err != nil {
		return nil, fmt.Errorf("submission: count assignment %d submissions: %w", assignmentID, err)
	}
	for counts.Next() {
		var userID int64
		var n int
		if err := counts.Scan(&userID, &n); err != nil {
			counts.Close()
			return nil, fmt.Errorf("submission: scan submission count: %w", err)
		}
		items[index[userID]].SubmissionCount = n
	}
	counts.Close()
	if err := counts.Err(); err != nil {
		return nil, fmt.Errorf("submission: submission count rows: %w", err)
	}

	latest, err := s.pool.Query(ctx, `
		SELECT DISTINCT ON (user_id) user_id, id, status, total_score, max_score, is_late, stale_grade, submitted_at
		FROM submissions
		WHERE assignment_id = $1 AND user_id = ANY($2) AND status <> 'CANCELLED'
		ORDER BY user_id, submitted_at DESC, id DESC`, assignmentID, ids)
	if err != nil {
		return nil, fmt.Errorf("submission: latest assignment %d submissions: %w", assignmentID, err)
	}
	for latest.Next() {
		var userID int64
		var sub RecapSubmission
		if err := latest.Scan(&userID, &sub.ID, &sub.Status, &sub.TotalScore, &sub.MaxScore,
			&sub.IsLate, &sub.StaleGrade, &sub.SubmittedAt); err != nil {
			latest.Close()
			return nil, fmt.Errorf("submission: scan latest submission: %w", err)
		}
		sub.SubmittedAt = sub.SubmittedAt.UTC()
		items[index[userID]].LatestSubmission = &sub
	}
	latest.Close()
	if err := latest.Err(); err != nil {
		return nil, fmt.Errorf("submission: latest submission rows: %w", err)
	}
	if !graded {
		// A practice or pre-test assignment has no grade: its submissions stay listed, without scores.
		for i := range items {
			if items[i].LatestSubmission != nil {
				items[i].LatestSubmission.TotalScore, items[i].LatestSubmission.MaxScore = nil, nil
			}
		}
		return items, nil
	}

	// The best graded submission of each live question, per user. Deleted questions are not in the
	// columns, so their grades are skipped by the join.
	best, err := s.pool.Query(ctx, `
		SELECT DISTINCT ON (s.user_id, s.question_id) s.user_id, s.question_id,
			s.id, s.status, s.total_score, s.max_score, s.is_late, s.stale_grade, s.submitted_at
		FROM submissions s
		JOIN questions q ON q.id = s.question_id
		WHERE s.assignment_id = $1 AND s.user_id = ANY($2) AND NOT q.is_deleted
			AND s.status = 'COMPLETED' AND s.total_score IS NOT NULL
		ORDER BY s.user_id, s.question_id, s.total_score DESC, s.submitted_at DESC, s.id DESC`, assignmentID, ids)
	if err != nil {
		return nil, fmt.Errorf("submission: best assignment %d submissions: %w", assignmentID, err)
	}
	column := make(map[int64]int, len(columns))
	for j, c := range columns {
		column[c.ID] = j
	}
	for best.Next() {
		var userID, questionID int64
		var sub RecapSubmission
		if err := best.Scan(&userID, &questionID, &sub.ID, &sub.Status, &sub.TotalScore, &sub.MaxScore,
			&sub.IsLate, &sub.StaleGrade, &sub.SubmittedAt); err != nil {
			best.Close()
			return nil, fmt.Errorf("submission: scan best submission: %w", err)
		}
		sub.SubmittedAt = sub.SubmittedAt.UTC()
		row := &items[index[userID]]
		row.Questions[column[questionID]].BestSubmission = &sub
		if row.TotalScore == nil {
			row.TotalScore, row.MaxScore = new(int), new(int)
		}
		// total_score and max_score are set together (a CHECK), so a graded submission has both.
		if sub.TotalScore != nil && sub.MaxScore != nil {
			*row.TotalScore += *sub.TotalScore
			*row.MaxScore += *sub.MaxScore
		}
	}
	best.Close()
	if err := best.Err(); err != nil {
		return nil, fmt.Errorf("submission: best submission rows: %w", err)
	}
	return items, nil
}
