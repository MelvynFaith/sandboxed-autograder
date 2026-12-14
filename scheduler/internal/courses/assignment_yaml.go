package courses

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
)

// AssignmentExport is what the YAML export of an assignment (SRS 7.3, schema_version 3) is made of:
// its title and every question that is not deleted, in order, each as the export of a single question.
type AssignmentExport struct {
	Title     string
	Questions []TestCaseExport
}

// ExportAssignment reads an assignment with all its questions and their test cases, hidden ones
// included, from one snapshot. The caller must be a manager of the assignment.
func (s *Store) ExportAssignment(ctx context.Context, assignmentID int64) (AssignmentExport, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return AssignmentExport{}, fmt.Errorf("begin export assignment: %w", err)
	}
	defer tx.Rollback(ctx)

	var export AssignmentExport
	if err := tx.QueryRow(ctx, `SELECT title FROM assignments WHERE id = $1`, assignmentID).Scan(&export.Title); err != nil {
		return AssignmentExport{}, fmt.Errorf("get assignment for export: %w", err)
	}
	rows, err := tx.Query(ctx, `SELECT id FROM questions WHERE assignment_id = $1 AND NOT is_deleted ORDER BY position`, assignmentID)
	if err != nil {
		return AssignmentExport{}, fmt.Errorf("list questions for export: %w", err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return AssignmentExport{}, fmt.Errorf("scan questions for export: %w", err)
	}
	export.Questions = make([]TestCaseExport, 0, len(ids))
	for _, id := range ids {
		question, err := exportQuestion(ctx, tx, id)
		if err != nil {
			return AssignmentExport{}, err
		}
		export.Questions = append(export.Questions, question)
	}
	return export, nil
}

// ImportedAssignmentQuestion is one question of an import file (schema_version 3). A nil field is absent
// from the file: for a question that already exists it leaves that part as it is, and for a new question
// Description, Languages and Limit are required (ImportFieldError).
type ImportedAssignmentQuestion struct {
	Title       string
	Description *string
	Languages   []string
	CodeRules   *CodeRules
	Limit       *ResourceLimit
	TestCases   []TestCase
}

// ImportFieldError says which entry of an import file cannot be applied to the assignment, in words for
// the lecturer. It is a problem with the file, not with the server.
type ImportFieldError struct {
	Index   int
	Title   string
	Message string
}

func (e *ImportFieldError) Error() string {
	return fmt.Sprintf("questions[%d] (%q): %s", e.Index, e.Title, e.Message)
}

// The outcome of one question of an import.
const (
	ImportQuestionCreated   = "created"
	ImportQuestionUpdated   = "updated"
	ImportQuestionUnchanged = "unchanged"
)

// AssignmentImportQuestion is what an import did to one question of the file.
type AssignmentImportQuestion struct {
	Title            string
	Action           string
	TestCasesCreated int
	TestCasesUpdated int
}

// AssignmentImportResult lists, in file order, what an import did to each question.
type AssignmentImportResult struct {
	Questions []AssignmentImportQuestion
}

// ImportAssignmentQuestions applies an import file to an assignment in one transaction: every question
// of the file is matched by its title to a question of the assignment that is not deleted, and updated
// like ImportTestCases does (languages, code rules, resource limit, then the test cases matched by
// external_id), or created after the last one when there is none, with its resource limit and test
// cases. The description is changed only when the file has one that differs. Questions the file does
// not mention are left alone, so importing a part of an assignment never deletes the rest.
//
// A title that two questions of the assignment share cannot be matched and is refused, so is a new
// question without a description, languages or resource limit. Nothing is written if any entry fails.
// The assignment row is locked first, as CreateQuestion does, so positions cannot collide.
func (s *Store) ImportAssignmentQuestions(ctx context.Context, assignmentID int64, questions []ImportedAssignmentQuestion, actorID int64) (AssignmentImportResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return AssignmentImportResult{}, fmt.Errorf("begin import assignment: %w", err)
	}
	defer tx.Rollback(ctx)

	var locked int64
	if err := tx.QueryRow(ctx, `SELECT id FROM assignments WHERE id = $1 FOR UPDATE`, assignmentID).Scan(&locked); err != nil {
		return AssignmentImportResult{}, fmt.Errorf("lock assignment for import: %w", err)
	}
	rows, err := tx.Query(ctx, `SELECT id, title, description FROM questions WHERE assignment_id = $1 AND NOT is_deleted ORDER BY position`, assignmentID)
	if err != nil {
		return AssignmentImportResult{}, fmt.Errorf("list questions for import: %w", err)
	}
	type existing struct {
		id          int64
		description string
		count       int
	}
	byTitle := make(map[string]*existing)
	for rows.Next() {
		var id int64
		var title, description string
		if err := rows.Scan(&id, &title, &description); err != nil {
			rows.Close()
			return AssignmentImportResult{}, fmt.Errorf("scan question for import: %w", err)
		}
		key := strings.TrimSpace(title)
		if known, ok := byTitle[key]; ok {
			known.count++
			continue
		}
		byTitle[key] = &existing{id: id, description: description, count: 1}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return AssignmentImportResult{}, fmt.Errorf("question rows for import: %w", err)
	}
	var next int
	if err := tx.QueryRow(ctx, `SELECT COALESCE(max(position), 0) + 1 FROM questions WHERE assignment_id = $1`, assignmentID).Scan(&next); err != nil {
		return AssignmentImportResult{}, fmt.Errorf("next question position: %w", err)
	}

	result := AssignmentImportResult{Questions: make([]AssignmentImportQuestion, 0, len(questions))}
	for i, entry := range questions {
		outcome := AssignmentImportQuestion{Title: entry.Title, Action: ImportQuestionUnchanged}
		current, found := byTitle[entry.Title]
		if found && current.count > 1 {
			return AssignmentImportResult{}, &ImportFieldError{i, entry.Title, "judul ini dipakai lebih dari satu soal di assignment, jadi tidak bisa dicocokkan. Ubah salah satu judulnya dulu."}
		}

		if !found {
			var missing []string
			if entry.Description == nil {
				missing = append(missing, "description")
			}
			if len(entry.Languages) == 0 {
				missing = append(missing, "languages")
			}
			if entry.Limit == nil {
				missing = append(missing, "resource_limit")
			}
			if len(missing) > 0 {
				return AssignmentImportResult{}, &ImportFieldError{i, entry.Title, "soal baru wajib punya " + strings.Join(missing, ", ") + "."}
			}
			rules := CodeRules{Constructs: []string{}, Names: []string{}}
			if entry.CodeRules != nil {
				rules = *entry.CodeRules
			}
			if err := CheckRulesForLanguages(entry.Languages, rules); err != nil {
				if errors.Is(err, ErrCodeRulesNotSupported) {
					return AssignmentImportResult{}, &ImportFieldError{i, entry.Title, "code_rules hanya bisa dipakai jika Python satu-satunya bahasa soal."}
				}
				return AssignmentImportResult{}, err
			}
			question, err := insertQuestion(ctx, tx, Question{
				AssignmentID: assignmentID, Title: entry.Title, Description: *entry.Description,
				Languages: entry.Languages, CodeRules: rules,
			}, next)
			if err != nil {
				return AssignmentImportResult{}, err
			}
			next++
			limit := *entry.Limit
			limit.QuestionID = question.ID
			if err := insertResourceLimit(ctx, tx, limit); err != nil {
				return AssignmentImportResult{}, err
			}
			if err := audit.Record(ctx, tx, actorID, audit.EventQuestionCreated, map[string]any{
				"assignment_id": assignmentID, "question_id": question.ID, "position": question.Position,
				"title": entry.Title, "languages": entry.Languages, "source": "yaml_import",
			}, 0); err != nil {
				return AssignmentImportResult{}, err
			}
			imported, err := importQuestion(ctx, tx, question.ID, ImportedQuestion{}, nil, entry.TestCases, actorID)
			if err != nil {
				return AssignmentImportResult{}, err
			}
			outcome.Action = ImportQuestionCreated
			outcome.TestCasesCreated, outcome.TestCasesUpdated = imported.Created, imported.Updated
			byTitle[entry.Title] = &existing{id: question.ID, description: *entry.Description, count: 1}
			result.Questions = append(result.Questions, outcome)
			continue
		}

		changed := false
		if entry.Description != nil && *entry.Description != current.description {
			if _, err := tx.Exec(ctx, `UPDATE questions SET description = $2, updated_at = now() WHERE id = $1`, current.id, *entry.Description); err != nil {
				return AssignmentImportResult{}, fmt.Errorf("update question description for import: %w", err)
			}
			if err := audit.Record(ctx, tx, actorID, audit.EventQuestionUpdated, map[string]any{
				"question_id": current.id, "title": entry.Title, "source": "yaml_import",
			}, 0); err != nil {
				return AssignmentImportResult{}, err
			}
			current.description = *entry.Description
			changed = true
		}
		imported, err := importQuestion(ctx, tx, current.id, ImportedQuestion{Languages: slices.Clone(entry.Languages), CodeRules: entry.CodeRules}, entry.Limit, entry.TestCases, actorID)
		if errors.Is(err, ErrCodeRulesNotSupported) {
			return AssignmentImportResult{}, &ImportFieldError{i, entry.Title, "code_rules hanya bisa dipakai jika Python satu-satunya bahasa soal."}
		}
		if err != nil {
			return AssignmentImportResult{}, err
		}
		if imported.Created+imported.Updated > 0 || imported.LanguagesChanged || imported.CodeRulesChanged || imported.LimitChanged {
			changed = true
		}
		if changed {
			outcome.Action = ImportQuestionUpdated
		}
		outcome.TestCasesCreated, outcome.TestCasesUpdated = imported.Created, imported.Updated
		result.Questions = append(result.Questions, outcome)
	}
	if err := tx.Commit(ctx); err != nil {
		return AssignmentImportResult{}, fmt.Errorf("commit import assignment: %w", err)
	}
	return result, nil
}
