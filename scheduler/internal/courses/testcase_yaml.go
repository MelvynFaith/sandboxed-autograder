package courses

import (
	"context"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
)

// TestCaseExport is what the YAML export of a question (SRS 7.3) is made of.
type TestCaseExport struct {
	QuestionTitle string
	Description   string
	Languages     []string
	CodeRules     CodeRules
	ResourceLimit ResourceLimit
	TestCases     []TestCase
}

// ImportedQuestion is what an import file may set on the question besides its resource limit and test
// cases (schema_version 2). A nil field is absent from the file and leaves the question as it is.
type ImportedQuestion struct {
	Languages []string
	CodeRules *CodeRules
}

// TestCaseImportResult counts what an import changed. A test case that the file repeats unchanged
// is neither created nor updated, and languages or code rules the file repeats unchanged are not
// reported as changed.
type TestCaseImportResult struct {
	Created          int
	Updated          int
	LanguagesChanged bool
	CodeRulesChanged bool
	LimitChanged     bool
}

// ExportTestCases reads the title, the languages, the code rules, the resource limit and the test cases
// of a question that are not deleted, in the order they were created. All three come from one snapshot, so a concurrent change
// cannot give a file that mixes two states. Hidden test cases are included: the caller must be a manager.
func (s *Store) ExportTestCases(ctx context.Context, questionID int64) (TestCaseExport, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return TestCaseExport{}, fmt.Errorf("begin export test cases: %w", err)
	}
	defer tx.Rollback(ctx)
	return exportQuestion(ctx, tx, questionID)
}

// exportQuestion reads one question for an export inside tx, which the caller opened as a repeatable-read
// read-only transaction so that everything it reads comes from one snapshot.
func exportQuestion(ctx context.Context, tx pgx.Tx, questionID int64) (TestCaseExport, error) {
	var export TestCaseExport
	limit := &export.ResourceLimit
	err := tx.QueryRow(ctx, `
		SELECT q.title, q.description, q.languages, q.forbidden_constructs, q.forbidden_names,
			r.question_id, r.cpu_time_ms, r.memory_mb, r.max_processes, r.timeout_s,
			r.max_output_bytes, r.tmpfs_size_mb
		FROM questions q
		JOIN resource_limits r ON r.question_id = q.id
		WHERE q.id = $1 AND NOT q.is_deleted
	`, questionID).Scan(
		&export.QuestionTitle, &export.Description, &export.Languages, &export.CodeRules.Constructs, &export.CodeRules.Names,
		&limit.QuestionID, &limit.CPUTimeMS, &limit.MemoryMB,
		&limit.MaxProcesses, &limit.TimeoutS, &limit.MaxOutputBytes, &limit.TmpfsSizeMB,
	)
	if err != nil {
		return TestCaseExport{}, fmt.Errorf("get question for export: %w", err)
	}

	rows, err := tx.Query(ctx, `
		SELECT id, question_id, external_id, input, expected_output, weight, is_hidden, match_mode
		FROM test_cases
		WHERE question_id = $1 AND NOT is_deleted
		ORDER BY id
	`, questionID)
	if err != nil {
		return TestCaseExport{}, fmt.Errorf("list test cases for export: %w", err)
	}
	defer rows.Close()

	export.TestCases = make([]TestCase, 0)
	for rows.Next() {
		var testCase TestCase
		if err := rows.Scan(
			&testCase.ID, &testCase.QuestionID, &testCase.ExternalID, &testCase.Input,
			&testCase.ExpectedOutput, &testCase.Weight, &testCase.IsHidden, &testCase.MatchMode,
		); err != nil {
			return TestCaseExport{}, fmt.Errorf("scan test case for export: %w", err)
		}
		export.TestCases = append(export.TestCases, testCase)
	}
	if err := rows.Err(); err != nil {
		return TestCaseExport{}, fmt.Errorf("export test case rows: %w", err)
	}
	return export, nil
}

// ImportTestCases applies an imported document to a question in one transaction: the languages and
// code rules of settings that are not nil, the resource limit when limit is not nil, then every test
// case. The languages and rules follow the same checks as UpdateQuestion: code rules exist for Python
// alone (ErrCodeRulesNotSupported), judged on the languages the question will have after the import,
// and removing a language only stops new submissions in it. A test case is matched to the one of the
// question with the same external_id (SRS 7.3): it is updated when its content differs, created
// when there is none. A matching test case that was soft deleted is brought back, which keeps the
// results already recorded against it. Test cases the file does not mention are left alone.
//
// Like every other test case change, a created or updated test case marks the submissions of the
// question stale (SRS 7.1). An import that adds test cases or raises the timeout beyond MaxGradingTime
// is refused with a *GradingTimeError. A change of languages or code rules writes a QUESTION_UPDATED audit row
// as well as the TEST_CASES_IMPORTED one, so a filter on one event still finds it. Nothing is written
// if any statement fails.
func (s *Store) ImportTestCases(ctx context.Context, questionID int64, settings ImportedQuestion, limit *ResourceLimit, testCases []TestCase, actorID int64) (TestCaseImportResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return TestCaseImportResult{}, fmt.Errorf("begin import test cases: %w", err)
	}
	defer tx.Rollback(ctx)
	result, err := importQuestion(ctx, tx, questionID, settings, limit, testCases, actorID)
	if err != nil {
		return TestCaseImportResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return TestCaseImportResult{}, fmt.Errorf("commit import test cases: %w", err)
	}
	return result, nil
}

// importQuestion is ImportTestCases inside a transaction the caller owns, so an import of a whole
// assignment can apply several questions in one transaction.
func importQuestion(ctx context.Context, tx pgx.Tx, questionID int64, settings ImportedQuestion, limit *ResourceLimit, testCases []TestCase, actorID int64) (TestCaseImportResult, error) {
	// The lock serialises imports of the same question, so two of them cannot both decide to
	// create the same external_id.
	var title string
	var currentLanguages []string
	var currentRules CodeRules
	if err := tx.QueryRow(ctx, `
		SELECT title, languages, forbidden_constructs, forbidden_names FROM questions WHERE id = $1 FOR UPDATE
	`, questionID).Scan(&title, &currentLanguages, &currentRules.Constructs, &currentRules.Names); err != nil {
		return TestCaseImportResult{}, fmt.Errorf("lock question for import: %w", err)
	}
	var result TestCaseImportResult
	if settings.Languages != nil || settings.CodeRules != nil {
		nextLanguages, nextRules := currentLanguages, currentRules
		if settings.Languages != nil {
			nextLanguages = settings.Languages
		}
		if settings.CodeRules != nil {
			nextRules = *settings.CodeRules
		}
		if err := CheckRulesForLanguages(nextLanguages, nextRules); err != nil {
			return TestCaseImportResult{}, err
		}
		result.LanguagesChanged = !slices.Equal(currentLanguages, nextLanguages)
		result.CodeRulesChanged = !slices.Equal(currentRules.Constructs, nextRules.Constructs) ||
			!slices.Equal(currentRules.Names, nextRules.Names)
		if result.LanguagesChanged || result.CodeRulesChanged {
			if _, err := tx.Exec(ctx, `
				UPDATE questions
				SET languages = $2, forbidden_constructs = $3, forbidden_names = $4, updated_at = now()
				WHERE id = $1
			`, questionID, nextLanguages, nextRules.Constructs, nextRules.Names); err != nil {
				return TestCaseImportResult{}, fmt.Errorf("update question settings for import: %w", err)
			}
			if err := audit.Record(ctx, tx, actorID, audit.EventQuestionUpdated, map[string]any{
				"question_id": questionID, "title": title, "languages": nextLanguages,
				"code_rules_changed": result.CodeRulesChanged, "source": "yaml_import",
			}, 0); err != nil {
				return TestCaseImportResult{}, err
			}
		}
	}
	limitChanged, longer := false, false // longer: the test cases may take more time than before
	if limit != nil {
		limit.QuestionID = questionID
		var before ResourceLimit
		if err := tx.QueryRow(ctx, `
			SELECT question_id, cpu_time_ms, memory_mb, max_processes, timeout_s, max_output_bytes, tmpfs_size_mb
			FROM resource_limits WHERE question_id = $1
		`, questionID).Scan(&before.QuestionID, &before.CPUTimeMS, &before.MemoryMB, &before.MaxProcesses,
			&before.TimeoutS, &before.MaxOutputBytes, &before.TmpfsSizeMB); err != nil {
			return TestCaseImportResult{}, fmt.Errorf("read resource limit for import: %w", err)
		}
		if _, err := updateResourceLimit(ctx, tx, *limit); err != nil {
			return TestCaseImportResult{}, err
		}
		limitChanged = before != *limit
		longer = limit.TimeoutS > before.TimeoutS
		result.LimitChanged = limitChanged
	}

	type storedTestCase struct {
		TestCase
		isDeleted bool
	}
	stored := make(map[string]storedTestCase)
	rows, err := tx.Query(ctx, `
		SELECT id, external_id, input, expected_output, weight, is_hidden, match_mode, is_deleted
		FROM test_cases WHERE question_id = $1
	`, questionID)
	if err != nil {
		return TestCaseImportResult{}, fmt.Errorf("list test cases for import: %w", err)
	}
	for rows.Next() {
		var testCase storedTestCase
		if err := rows.Scan(
			&testCase.ID, &testCase.ExternalID, &testCase.Input, &testCase.ExpectedOutput,
			&testCase.Weight, &testCase.IsHidden, &testCase.MatchMode, &testCase.isDeleted,
		); err != nil {
			rows.Close()
			return TestCaseImportResult{}, fmt.Errorf("scan test case for import: %w", err)
		}
		stored[testCase.ExternalID] = testCase
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return TestCaseImportResult{}, fmt.Errorf("import test case rows: %w", err)
	}

	batch := &pgx.Batch{}
	for _, testCase := range testCases {
		current, exists := stored[testCase.ExternalID]
		switch {
		case !exists:
			batch.Queue(`
				INSERT INTO test_cases (
					question_id, external_id, input, expected_output, weight, is_hidden, match_mode
				) VALUES ($1, $2, $3, $4, $5, $6, $7)
			`, questionID, testCase.ExternalID, testCase.Input, testCase.ExpectedOutput,
				testCase.Weight, testCase.IsHidden, testCase.MatchMode)
			result.Created++
			longer = true
		case current.isDeleted || current.Input != testCase.Input ||
			current.ExpectedOutput != testCase.ExpectedOutput || current.Weight != testCase.Weight ||
			current.IsHidden != testCase.IsHidden || current.MatchMode != testCase.MatchMode:
			batch.Queue(`
				UPDATE test_cases
				SET input = $2, expected_output = $3, weight = $4, is_hidden = $5, match_mode = $6,
					is_deleted = false, updated_at = now()
				WHERE id = $1
			`, current.ID, testCase.Input, testCase.ExpectedOutput, testCase.Weight,
				testCase.IsHidden, testCase.MatchMode)
			result.Updated++
			longer = longer || current.isDeleted
		}
	}
	if batch.Len() > 0 {
		results := tx.SendBatch(ctx, batch)
		for i := 0; i < batch.Len(); i++ {
			if _, err := results.Exec(); err != nil {
				results.Close()
				return TestCaseImportResult{}, fmt.Errorf("write imported test case: %w", err)
			}
		}
		if err := results.Close(); err != nil {
			return TestCaseImportResult{}, fmt.Errorf("close imported test case batch: %w", err)
		}
		if err := markQuestionSubmissionsStale(ctx, tx, questionID); err != nil {
			return TestCaseImportResult{}, err
		}
	}
	if longer {
		if err := checkGradingTime(ctx, tx, questionID); err != nil {
			return TestCaseImportResult{}, err
		}
	}
	if batch.Len() > 0 || limitChanged || result.LanguagesChanged || result.CodeRulesChanged {
		if err := audit.Record(ctx, tx, actorID, audit.EventTestCasesImported, map[string]any{
			"question_id": questionID, "created": result.Created, "updated": result.Updated,
			"resource_limit_changed": limitChanged, "languages_changed": result.LanguagesChanged,
			"code_rules_changed": result.CodeRulesChanged,
		}, 0); err != nil {
			return TestCaseImportResult{}, err
		}
	}
	return result, nil
}
