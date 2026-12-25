package courses

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
	"github.com/jackc/pgx/v5"
)

// Question is one problem of an assignment. It is graded on its own: its test cases, resource limit,
// languages and code rules belong to it, and a submission is made to one question. The deadlines are the
// assignment's.
type Question struct {
	ID           int64     `json:"id"`
	AssignmentID int64     `json:"assignment_id"`
	Position     int       `json:"position"`
	Title        string    `json:"title"`
	Description  string    `json:"description"`
	Languages    []string  `json:"languages"`
	CodeRules    CodeRules `json:"code_rules"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// ListQuestions returns the questions of an assignment that are not deleted, in position order.
func (s *Store) ListQuestions(ctx context.Context, assignmentID int64) ([]Question, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, assignment_id, position, title, description, languages,
			forbidden_constructs, forbidden_names, updated_at
		FROM questions WHERE assignment_id = $1 AND NOT is_deleted
		ORDER BY position
	`, assignmentID)
	if err != nil {
		return nil, fmt.Errorf("list questions: %w", err)
	}
	defer rows.Close()
	questions := []Question{}
	for rows.Next() {
		var q Question
		if err := rows.Scan(&q.ID, &q.AssignmentID, &q.Position, &q.Title, &q.Description, &q.Languages,
			&q.CodeRules.Constructs, &q.CodeRules.Names, &q.UpdatedAt); err != nil {
			return nil, fmt.Errorf("scan question: %w", err)
		}
		questions = append(questions, q)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list question rows: %w", err)
	}
	return questions, nil
}

// QuestionStats is what a manager of an assignment sees next to each question in the list: how many
// test cases it has (hidden ones counted and told apart) and the highest score, the sum of their weights.
type QuestionStats struct {
	TestCaseCount       int `json:"test_case_count"`
	HiddenTestCaseCount int `json:"hidden_test_case_count"`
	MaxScore            int `json:"max_score"`
}

// ListQuestionStats returns the test case figures of the questions of an assignment that are not
// deleted, by question id. A question without test cases has no entry: its figures are all zero. Test
// cases that were retired (is_deleted) are not counted, as in the grading of a submission.
func (s *Store) ListQuestionStats(ctx context.Context, assignmentID int64) (map[int64]QuestionStats, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT t.question_id, count(*), count(*) FILTER (WHERE t.is_hidden), COALESCE(sum(t.weight), 0)
		FROM test_cases t
		JOIN questions q ON q.id = t.question_id
		WHERE q.assignment_id = $1 AND NOT q.is_deleted AND NOT t.is_deleted
		GROUP BY t.question_id
	`, assignmentID)
	if err != nil {
		return nil, fmt.Errorf("question stats: %w", err)
	}
	defer rows.Close()
	stats := map[int64]QuestionStats{}
	for rows.Next() {
		var questionID int64
		var stat QuestionStats
		if err := rows.Scan(&questionID, &stat.TestCaseCount, &stat.HiddenTestCaseCount, &stat.MaxScore); err != nil {
			return nil, fmt.Errorf("scan question stats: %w", err)
		}
		stats[questionID] = stat
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("question stats rows: %w", err)
	}
	return stats, nil
}

// QuestionByID returns a question that is not deleted. A missing one is pgx.ErrNoRows, wrapped.
func (s *Store) QuestionByID(ctx context.Context, questionID int64) (Question, error) {
	var q Question
	err := s.pool.QueryRow(ctx, `
		SELECT id, assignment_id, position, title, description, languages,
			forbidden_constructs, forbidden_names, updated_at
		FROM questions WHERE id = $1 AND NOT is_deleted
	`, questionID).Scan(&q.ID, &q.AssignmentID, &q.Position, &q.Title, &q.Description, &q.Languages,
		&q.CodeRules.Constructs, &q.CodeRules.Names, &q.UpdatedAt)
	if err != nil {
		return Question{}, fmt.Errorf("get question: %w", err)
	}
	return q, nil
}

// insertQuestion stores a question at the given position inside tx.
func insertQuestion(ctx context.Context, tx pgx.Tx, q Question, position int) (Question, error) {
	err := tx.QueryRow(ctx, `
		INSERT INTO questions (assignment_id, position, title, description, languages,
			forbidden_constructs, forbidden_names)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id, position
	`, q.AssignmentID, position, q.Title, q.Description, q.Languages, q.CodeRules.Constructs, q.CodeRules.Names,
	).Scan(&q.ID, &q.Position)
	if err != nil {
		return Question{}, fmt.Errorf("create question: %w", err)
	}
	return q, nil
}

// CreateQuestion adds a question after the last one of the assignment, with its resource limit, in one
// transaction. The assignment row is locked so two lecturers cannot both take the same position. The
// languages must be a normalized, non-empty list (language.Normalize).
func (s *Store) CreateQuestion(ctx context.Context, assignmentID int64, title, description string, languages []string, rules CodeRules, limit ResourceLimit, actorID int64) (Question, error) {
	if err := CheckRulesForLanguages(languages, rules); err != nil {
		return Question{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Question{}, fmt.Errorf("begin create question: %w", err)
	}
	defer tx.Rollback(ctx)

	var locked int64
	if err := tx.QueryRow(ctx, `SELECT id FROM assignments WHERE id = $1 FOR UPDATE`, assignmentID).Scan(&locked); err != nil {
		return Question{}, fmt.Errorf("lock assignment for question: %w", err)
	}
	var next int
	if err := tx.QueryRow(ctx, `SELECT COALESCE(max(position), 0) + 1 FROM questions WHERE assignment_id = $1`, assignmentID).Scan(&next); err != nil {
		return Question{}, fmt.Errorf("next question position: %w", err)
	}
	question, err := insertQuestion(ctx, tx, Question{
		AssignmentID: assignmentID, Title: title, Description: description, Languages: languages, CodeRules: rules,
	}, next)
	if err != nil {
		return Question{}, err
	}
	limit.QuestionID = question.ID
	if err := insertResourceLimit(ctx, tx, limit); err != nil {
		return Question{}, err
	}
	if err := audit.Record(ctx, tx, actorID, audit.EventQuestionCreated, map[string]any{
		"assignment_id": assignmentID, "question_id": question.ID, "position": next, "title": title, "languages": languages,
	}, 0); err != nil {
		return Question{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Question{}, fmt.Errorf("commit create question: %w", err)
	}
	question.Title, question.Description, question.Languages, question.CodeRules = title, description, languages, rules
	return question, nil
}

// UpdateQuestion changes the title, description, languages and code rules of a question. A nil languages or
// rules keeps the current ones. Removing a language only stops new submissions in it: every submission
// keeps the language it was made in, and the grader runs that one. Code rules exist for Python alone
// (ErrCodeRulesNotSupported). It returns false when the question does not exist or is deleted.
//
// The question row is locked first. A submission takes a shared lock on it when it is created, so a
// submission in a language that is being removed cannot slip in between the check and the update.
func (s *Store) UpdateQuestion(ctx context.Context, questionID int64, title, description string, languages []string, rules *CodeRules, actorID int64) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, fmt.Errorf("begin update question: %w", err)
	}
	defer tx.Rollback(ctx)

	var current []string
	var stored CodeRules
	err = tx.QueryRow(ctx, `
		SELECT languages, forbidden_constructs, forbidden_names FROM questions
		WHERE id = $1 AND NOT is_deleted FOR UPDATE
	`, questionID).Scan(&current, &stored.Constructs, &stored.Names)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("lock question: %w", err)
	}

	next := current
	if languages != nil {
		next = languages
	}
	effective := stored
	if rules != nil {
		effective = *rules
	}
	if err := CheckRulesForLanguages(next, effective); err != nil {
		return false, err
	}

	var constructs, names []string // nil is NULL, which COALESCE turns into "keep"
	if rules != nil {
		constructs, names = rules.Constructs, rules.Names
	}
	if _, err := tx.Exec(ctx, `
		UPDATE questions
		SET title = $2, description = $3, languages = $4,
			forbidden_constructs = COALESCE($5::text[], forbidden_constructs),
			forbidden_names = COALESCE($6::text[], forbidden_names),
			updated_at = now()
		WHERE id = $1
	`, questionID, title, description, next, constructs, names); err != nil {
		return false, fmt.Errorf("update question: %w", err)
	}
	if err := audit.Record(ctx, tx, actorID, audit.EventQuestionUpdated, map[string]any{
		"question_id": questionID, "title": title, "languages": next, "code_rules_changed": rules != nil,
	}, 0); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("commit update question: %w", err)
	}
	return true, nil
}

// ErrLastQuestion means deleting the question would leave its assignment without any question, which
// nobody could submit to: an assignment is created with one question and keeps at least one.
var ErrLastQuestion = errors.New("the last question of an assignment cannot be deleted")

// DeleteQuestion removes a question. While submissions or results refer to it, it is only marked deleted,
// so the grades stay explainable; otherwise its test cases and limit go with it. It returns false when the
// question does not exist or is already deleted, and ErrLastQuestion when it is the only one left.
//
// The assignment row is locked before the question row, the order AddQuestion uses for the assignment,
// so two requests deleting the last two questions at the same time cannot both pass the count.
func (s *Store) DeleteQuestion(ctx context.Context, questionID, actorID int64) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, fmt.Errorf("begin delete question: %w", err)
	}
	defer tx.Rollback(ctx)

	var assignmentID int64
	err = tx.QueryRow(ctx, `SELECT assignment_id FROM questions WHERE id = $1 AND NOT is_deleted`, questionID).Scan(&assignmentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("find question for deletion: %w", err)
	}
	if _, err := tx.Exec(ctx, `SELECT 1 FROM assignments WHERE id = $1 FOR UPDATE`, assignmentID); err != nil {
		return false, fmt.Errorf("lock assignment for question deletion: %w", err)
	}
	var position int
	err = tx.QueryRow(ctx, `
		SELECT position FROM questions WHERE id = $1 AND NOT is_deleted FOR UPDATE
	`, questionID).Scan(&position)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("lock question for deletion: %w", err)
	}
	var remaining int
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM questions WHERE assignment_id = $1 AND NOT is_deleted
	`, assignmentID).Scan(&remaining); err != nil {
		return false, fmt.Errorf("count questions of the assignment: %w", err)
	}
	if remaining <= 1 {
		return false, ErrLastQuestion
	}
	var hasSubmissions bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM submissions WHERE question_id = $1)`, questionID).Scan(&hasSubmissions); err != nil {
		return false, fmt.Errorf("check question submissions: %w", err)
	}
	if hasSubmissions {
		_, err = tx.Exec(ctx, `UPDATE questions SET is_deleted = true, updated_at = now() WHERE id = $1`, questionID)
	} else {
		_, err = tx.Exec(ctx, `DELETE FROM questions WHERE id = $1`, questionID)
	}
	if err != nil {
		return false, fmt.Errorf("delete question: %w", err)
	}
	if err := audit.Record(ctx, tx, actorID, audit.EventQuestionDeleted, map[string]any{
		"assignment_id": assignmentID, "question_id": questionID, "position": position, "kept": hasSubmissions,
	}, 0); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("commit delete question: %w", err)
	}
	return true, nil
}

func insertResourceLimit(ctx context.Context, tx pgx.Tx, limit ResourceLimit) error {
	if err := checkTimeout(limit.TimeoutS); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO resource_limits (
			question_id, cpu_time_ms, memory_mb, max_processes, timeout_s, max_output_bytes, tmpfs_size_mb
		) VALUES ($1, $2, $3, $4, $5, $6, $7)
	`, limit.QuestionID, limit.CPUTimeMS, limit.MemoryMB, limit.MaxProcesses, limit.TimeoutS,
		limit.MaxOutputBytes, limit.TmpfsSizeMB); err != nil {
		return fmt.Errorf("create resource limit: %w", err)
	}
	return nil
}

func (s *Store) GetResourceLimit(ctx context.Context, questionID int64) (ResourceLimit, error) {
	var limit ResourceLimit
	err := s.pool.QueryRow(ctx, `
		SELECT question_id, cpu_time_ms, memory_mb, max_processes, timeout_s,
			max_output_bytes, tmpfs_size_mb
		FROM resource_limits WHERE question_id = $1
	`, questionID).Scan(
		&limit.QuestionID, &limit.CPUTimeMS, &limit.MemoryMB, &limit.MaxProcesses,
		&limit.TimeoutS, &limit.MaxOutputBytes, &limit.TmpfsSizeMB,
	)
	if err != nil {
		return ResourceLimit{}, fmt.Errorf("get resource limit: %w", err)
	}
	return limit, nil
}

// UpdateResourceLimit changes the limits of a question. It returns a *GradingTimeError if it raises the
// timeout so far that the test cases no longer fit MaxGradingTime.
func (s *Store) UpdateResourceLimit(ctx context.Context, limit ResourceLimit, actorID int64) (ResourceLimit, error) {
	var updated ResourceLimit
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var before int
		err := tx.QueryRow(ctx, `
			SELECT timeout_s FROM resource_limits WHERE question_id = $1 FOR UPDATE
		`, limit.QuestionID).Scan(&before)
		if err != nil {
			return fmt.Errorf("lock resource limit: %w", err)
		}
		if updated, err = updateResourceLimit(ctx, tx, limit); err != nil {
			return err
		}
		if updated.TimeoutS > before {
			if err := checkGradingTime(ctx, tx, limit.QuestionID); err != nil {
				return err
			}
		}
		return audit.Record(ctx, tx, actorID, audit.EventResourceLimitChanged, map[string]any{
			"question_id": updated.QuestionID, "cpu_time_ms": updated.CPUTimeMS,
			"memory_mb": updated.MemoryMB, "max_processes": updated.MaxProcesses,
			"timeout_s": updated.TimeoutS, "max_output_bytes": updated.MaxOutputBytes,
			"tmpfs_size_mb": updated.TmpfsSizeMB,
		}, 0)
	})
	if err != nil {
		return ResourceLimit{}, err
	}
	return updated, nil
}

// rowQuerier is what updateResourceLimit needs from a pool or a transaction.
type rowQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func updateResourceLimit(ctx context.Context, db rowQuerier, limit ResourceLimit) (ResourceLimit, error) {
	err := db.QueryRow(ctx, `
		UPDATE resource_limits SET
			cpu_time_ms = $2,
			memory_mb = $3,
			max_processes = $4,
			timeout_s = $5,
			max_output_bytes = $6,
			tmpfs_size_mb = $7,
			updated_at = now()
		WHERE question_id = $1
		RETURNING question_id, cpu_time_ms, memory_mb, max_processes, timeout_s,
			max_output_bytes, tmpfs_size_mb
	`, limit.QuestionID, limit.CPUTimeMS, limit.MemoryMB, limit.MaxProcesses, limit.TimeoutS,
		limit.MaxOutputBytes, limit.TmpfsSizeMB).Scan(
		&limit.QuestionID, &limit.CPUTimeMS, &limit.MemoryMB, &limit.MaxProcesses,
		&limit.TimeoutS, &limit.MaxOutputBytes, &limit.TmpfsSizeMB,
	)
	if err != nil {
		return ResourceLimit{}, fmt.Errorf("update resource limit: %w", err)
	}
	return limit, nil
}

func (s *Store) ListTestCases(ctx context.Context, questionID int64, includeHidden bool, page, pageSize int) (TestCasePage, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, question_id, external_id, input, expected_output, weight, is_hidden, match_mode
		FROM test_cases
		WHERE question_id = $1 AND NOT is_deleted AND ($2 OR NOT is_hidden)
		ORDER BY id
		LIMIT $3 OFFSET $4
	`, questionID, includeHidden, pageSize+1, (page-1)*pageSize)
	if err != nil {
		return TestCasePage{}, fmt.Errorf("list test cases: %w", err)
	}
	defer rows.Close()

	items := make([]TestCase, 0, pageSize+1)
	for rows.Next() {
		var testCase TestCase
		if err := rows.Scan(
			&testCase.ID, &testCase.QuestionID, &testCase.ExternalID, &testCase.Input,
			&testCase.ExpectedOutput, &testCase.Weight, &testCase.IsHidden, &testCase.MatchMode,
		); err != nil {
			return TestCasePage{}, fmt.Errorf("scan test case: %w", err)
		}
		items = append(items, testCase)
	}
	if err := rows.Err(); err != nil {
		return TestCasePage{}, fmt.Errorf("list test case rows: %w", err)
	}
	hasNext := len(items) > pageSize
	if hasNext {
		items = items[:pageSize]
	}
	return TestCasePage{Items: items, Page: page, PageSize: pageSize, HasNext: hasNext}, nil
}

// CreateTestCase adds a test case to a question. It returns a *GradingTimeError if the test cases would
// no longer fit MaxGradingTime.
func (s *Store) CreateTestCase(ctx context.Context, testCase TestCase, actorID int64) (TestCase, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return TestCase{}, fmt.Errorf("begin create test case: %w", err)
	}
	defer tx.Rollback(ctx)

	if testCase.ExternalID == "" {
		var questionID int64
		if err := tx.QueryRow(ctx, `SELECT id FROM questions WHERE id = $1 FOR UPDATE`, testCase.QuestionID).Scan(&questionID); err != nil {
			return TestCase{}, fmt.Errorf("lock question for test case: %w", err)
		}
		for nextID := int64(1); ; nextID++ {
			candidate := fmt.Sprintf("tc_%02d", nextID)
			var exists bool
			if err := tx.QueryRow(ctx, `
				SELECT EXISTS (
					SELECT 1 FROM test_cases WHERE question_id = $1 AND external_id = $2
				)
			`, testCase.QuestionID, candidate).Scan(&exists); err != nil {
				return TestCase{}, fmt.Errorf("generate test case external identifier: %w", err)
			}
			if !exists {
				testCase.ExternalID = candidate
				break
			}
			if nextID == int64(1<<63-1) {
				return TestCase{}, fmt.Errorf("generate test case external identifier: identifier space exhausted")
			}
		}
	}

	err = tx.QueryRow(ctx, `
		INSERT INTO test_cases (
			question_id, external_id, input, expected_output, weight, is_hidden, match_mode
		) VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING id
	`, testCase.QuestionID, testCase.ExternalID, testCase.Input, testCase.ExpectedOutput,
		testCase.Weight, testCase.IsHidden, testCase.MatchMode).Scan(&testCase.ID)
	if err != nil {
		return TestCase{}, fmt.Errorf("create test case: %w", err)
	}
	if err := checkGradingTime(ctx, tx, testCase.QuestionID); err != nil {
		return TestCase{}, err
	}
	if err := markQuestionSubmissionsStale(ctx, tx, testCase.QuestionID); err != nil {
		return TestCase{}, err
	}
	if err := recordTestCase(ctx, tx, actorID, audit.EventTestCaseCreated, testCase); err != nil {
		return TestCase{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return TestCase{}, fmt.Errorf("commit create test case: %w", err)
	}
	return testCase, nil
}

func (s *Store) UpdateTestCase(ctx context.Context, testCase TestCase, actorID int64) (TestCase, bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return TestCase{}, false, fmt.Errorf("begin update test case: %w", err)
	}
	defer tx.Rollback(ctx)

	err = tx.QueryRow(ctx, `
		SELECT question_id FROM test_cases WHERE id = $1 AND NOT is_deleted FOR UPDATE
	`, testCase.ID).Scan(&testCase.QuestionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return TestCase{}, false, nil
	}
	if err != nil {
		return TestCase{}, false, fmt.Errorf("lock test case for update: %w", err)
	}
	err = tx.QueryRow(ctx, `
		UPDATE test_cases
		SET external_id = COALESCE(NULLIF($2, ''), external_id),
			input = $3, expected_output = $4, weight = $5, is_hidden = $6,
			match_mode = $7, updated_at = now()
		WHERE id = $1 AND NOT is_deleted
		RETURNING id, question_id, external_id, input, expected_output, weight, is_hidden, match_mode
	`, testCase.ID, testCase.ExternalID, testCase.Input, testCase.ExpectedOutput, testCase.Weight,
		testCase.IsHidden, testCase.MatchMode).Scan(
		&testCase.ID, &testCase.QuestionID, &testCase.ExternalID, &testCase.Input,
		&testCase.ExpectedOutput, &testCase.Weight, &testCase.IsHidden, &testCase.MatchMode,
	)
	if err != nil {
		return TestCase{}, false, fmt.Errorf("update test case: %w", err)
	}
	if err := markQuestionSubmissionsStale(ctx, tx, testCase.QuestionID); err != nil {
		return TestCase{}, false, err
	}
	if err := recordTestCase(ctx, tx, actorID, audit.EventTestCaseUpdated, testCase); err != nil {
		return TestCase{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return TestCase{}, false, fmt.Errorf("commit update test case: %w", err)
	}
	return testCase, true, nil
}

func (s *Store) DeleteTestCase(ctx context.Context, testCaseID, actorID int64) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, fmt.Errorf("begin delete test case: %w", err)
	}
	defer tx.Rollback(ctx)

	var questionID int64
	var externalID string
	err = tx.QueryRow(ctx, `
		SELECT question_id, external_id FROM test_cases WHERE id = $1 AND NOT is_deleted FOR UPDATE
	`, testCaseID).Scan(&questionID, &externalID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("lock test case for deletion: %w", err)
	}
	var hasSubmissions bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM submissions WHERE question_id = $1)`, questionID).Scan(&hasSubmissions); err != nil {
		return false, fmt.Errorf("check question submissions: %w", err)
	}
	if hasSubmissions {
		_, err = tx.Exec(ctx, `
			UPDATE test_cases SET is_deleted = true, updated_at = now()
			WHERE id = $1
		`, testCaseID)
	} else {
		_, err = tx.Exec(ctx, `DELETE FROM test_cases WHERE id = $1`, testCaseID)
	}
	if err != nil {
		return false, fmt.Errorf("delete test case: %w", err)
	}
	if err := markQuestionSubmissionsStale(ctx, tx, questionID); err != nil {
		return false, err
	}
	if err := recordTestCase(ctx, tx, actorID, audit.EventTestCaseDeleted, TestCase{
		ID: testCaseID, QuestionID: questionID, ExternalID: externalID,
	}); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("commit delete test case: %w", err)
	}
	return true, nil
}

// recordTestCase writes the audit row of a test case change. It names the test case and its weight
// and visibility, never the input or the expected output: a hidden test case must stay hidden.
func recordTestCase(ctx context.Context, tx pgx.Tx, actorID int64, event string, testCase TestCase) error {
	return audit.Record(ctx, tx, actorID, event, map[string]any{
		"question_id": testCase.QuestionID, "testcase_id": testCase.ID,
		"external_id": testCase.ExternalID, "weight": testCase.Weight, "is_hidden": testCase.IsHidden,
	}, 0)
}

// markQuestionSubmissionsStale flags the submissions of one question: their grade was written against
// test cases that have changed. Other questions of the assignment are not affected.
func markQuestionSubmissionsStale(ctx context.Context, tx pgx.Tx, questionID int64) error {
	if _, err := tx.Exec(ctx, `
		UPDATE submissions SET stale_grade = true, updated_at = now()
		WHERE question_id = $1
	`, questionID); err != nil {
		return fmt.Errorf("mark question submissions stale: %w", err)
	}
	return nil
}

// CanManageQuestion reports whether the user may change the question: its course's lecturer or an admin.
func (s *Store) CanManageQuestion(ctx context.Context, questionID, userID int64, role string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1
			FROM questions q
			JOIN assignments a ON a.id = q.assignment_id
			JOIN courses c ON c.id = a.course_id
			WHERE q.id = $1 AND NOT q.is_deleted
				AND ($2 = 'ADMIN' OR ($2 = 'LECTURER' AND c.lecturer_id = $3))
		)
	`, questionID, role, userID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check question management access: %w", err)
	}
	return allowed, nil
}

// CanAccessQuestion reports whether the user may see the question: anyone who may see its assignment.
func (s *Store) CanAccessQuestion(ctx context.Context, questionID, userID int64, role string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1
			FROM questions q
			JOIN assignments a ON a.id = q.assignment_id
			JOIN courses c ON c.id = a.course_id
			WHERE q.id = $1 AND NOT q.is_deleted AND (
				$2 = 'ADMIN'
				OR ($2 = 'LECTURER' AND c.lecturer_id = $3)
				OR ($2 = 'STUDENT' AND EXISTS (
					SELECT 1 FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $3
				))
			)
		)
	`, questionID, role, userID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check question access: %w", err)
	}
	return allowed, nil
}

// CanManageTestCase reports whether the user may change the test case: its course's lecturer or an admin.
func (s *Store) CanManageTestCase(ctx context.Context, testCaseID, userID int64, role string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1
			FROM test_cases t
			JOIN questions q ON q.id = t.question_id
			JOIN assignments a ON a.id = q.assignment_id
			JOIN courses c ON c.id = a.course_id
			WHERE t.id = $1 AND NOT t.is_deleted
				AND ($2 = 'ADMIN' OR ($2 = 'LECTURER' AND c.lecturer_id = $3))
		)
	`, testCaseID, role, userID).Scan(&allowed)
	if err != nil {
		return false, fmt.Errorf("check test case management access: %w", err)
	}
	return allowed, nil
}
