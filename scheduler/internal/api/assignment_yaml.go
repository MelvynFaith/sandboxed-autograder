package api

import (
	_ "embed"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"gopkg.in/yaml.v3"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
)

// assignmentSchemaVersion is the schema_version of the import/export file of a whole assignment (SRS 7.3):
// the questions of an assignment, each with the keys of a question file of version 2.
const assignmentSchemaVersion = 3

// maxImportQuestions bounds one file. A file is at most maxRequestBytes anyway; this keeps one request
// from taking one long transaction for hundreds of questions.
const maxImportQuestions = 50

// assignmentTemplate is the example the dashboard offers next to the import. It is parsed by a test with
// the same code as an upload, so it can never drift into a file the server refuses.
//
//go:embed assignment_template.yaml
var assignmentTemplate []byte

// assignmentDocument is the YAML file of an assignment. Assignment is a remark only: an import never
// renames the assignment it is applied to.
type assignmentDocument struct {
	SchemaVersion *int                         `yaml:"schema_version"`
	Assignment    string                       `yaml:"assignment,omitempty"`
	Questions     []assignmentQuestionDocument `yaml:"questions"`
}

type assignmentQuestionDocument struct {
	Question      string             `yaml:"question"`
	Description   *string            `yaml:"description,omitempty"`
	Languages     *[]string          `yaml:"languages,omitempty"`
	CodeRules     *yamlCodeRules     `yaml:"code_rules,omitempty"`
	ResourceLimit *yamlResourceLimit `yaml:"resource_limit,omitempty"`
	TestCases     []yamlTestCase     `yaml:"test_cases"`
}

// parseAssignmentDocument decodes and validates an import file of an assignment. Each question is
// checked with the rules of a single-question file, and an error names the entry it is about.
func parseAssignmentDocument(data []byte) ([]courses.ImportedAssignmentQuestion, error) {
	var document assignmentDocument
	if err := decodeStrictYAML(data, &document); err != nil {
		return nil, err
	}
	if document.SchemaVersion == nil || *document.SchemaVersion != assignmentSchemaVersion {
		return nil, fmt.Errorf("schema_version wajib diisi dengan %d untuk berkas satu assignment.", assignmentSchemaVersion)
	}
	if len(document.Questions) == 0 {
		return nil, errors.New("questions wajib berisi minimal satu soal.")
	}
	if len(document.Questions) > maxImportQuestions {
		return nil, fmt.Errorf("questions maksimal %d soal per berkas.", maxImportQuestions)
	}
	questions := make([]courses.ImportedAssignmentQuestion, 0, len(document.Questions))
	seen := make(map[string]struct{}, len(document.Questions))
	for i, entry := range document.Questions {
		prefix := fmt.Sprintf("questions[%d]", i)
		title := strings.TrimSpace(entry.Question)
		if title == "" || strings.ContainsRune(title, '\x00') || !utf8.ValidString(title) {
			return nil, fmt.Errorf("%s.question wajib diisi dan tidak boleh mengandung karakter NUL.", prefix)
		}
		if _, dup := seen[title]; dup {
			return nil, fmt.Errorf("%s.question %q muncul lebih dari satu kali.", prefix, title)
		}
		seen[title] = struct{}{}
		if entry.Description != nil && strings.ContainsRune(*entry.Description, '\x00') {
			return nil, fmt.Errorf("%s (%q): description tidak boleh mengandung karakter NUL.", prefix, title)
		}
		settings, err := parseQuestionSettings(assignmentSchemaVersion, entry.Languages, entry.CodeRules)
		if err != nil {
			return nil, fmt.Errorf("%s (%q): %w", prefix, title, err)
		}
		limit, err := parseResourceLimit(entry.ResourceLimit)
		if err != nil {
			return nil, fmt.Errorf("%s (%q): %w", prefix, title, err)
		}
		testCases, err := parseTestCaseEntries(entry.TestCases)
		if err != nil {
			return nil, fmt.Errorf("%s (%q): %w", prefix, title, err)
		}
		questions = append(questions, courses.ImportedAssignmentQuestion{
			Title: title, Description: entry.Description, Languages: settings.Languages,
			CodeRules: settings.CodeRules, Limit: limit, TestCases: testCases,
		})
	}
	return questions, nil
}

// exportAssignmentQuestions answers GET /assignments/{id}/questions/export with the SRS 7.3 document of the
// whole assignment, schema_version 3. Hidden test cases are included, so only the lecturer of the course
// and an admin may call it.
func (a *API) exportAssignmentQuestions(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentManager(w, r, user, assignmentID) {
		return
	}
	export, err := a.courses.ExportAssignment(r.Context(), assignmentID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "export assignment", err)
		return
	}

	version := assignmentSchemaVersion
	document := assignmentDocument{
		SchemaVersion: &version, Assignment: export.Title,
		Questions: make([]assignmentQuestionDocument, 0, len(export.Questions)),
	}
	for _, question := range export.Questions {
		limit := question.ResourceLimit
		languages := question.Languages
		description := question.Description
		entry := assignmentQuestionDocument{
			Question: question.QuestionTitle, Description: &description, Languages: &languages,
			CodeRules: &yamlCodeRules{
				Constructs: nonNil(question.CodeRules.Constructs), Names: nonNil(question.CodeRules.Names),
			},
			ResourceLimit: &yamlResourceLimit{
				CPUTimeMS: limit.CPUTimeMS, MemoryMB: limit.MemoryMB, TmpfsSizeMB: limit.TmpfsSizeMB,
				MaxProcesses: limit.MaxProcesses, TimeoutS: limit.TimeoutS, MaxOutputBytes: limit.MaxOutputBytes,
			},
			TestCases: make([]yamlTestCase, 0, len(question.TestCases)),
		}
		for _, testCase := range question.TestCases {
			entry.TestCases = append(entry.TestCases, yamlTestCase{
				ExternalID: testCase.ExternalID, Input: testCase.Input, ExpectedOutput: testCase.ExpectedOutput,
				Weight: testCase.Weight, IsHidden: testCase.IsHidden, MatchMode: testCase.MatchMode,
			})
		}
		document.Questions = append(document.Questions, entry)
	}
	encoded, err := yaml.Marshal(document)
	if err != nil {
		internalError(w, "encode assignment YAML", err)
		return
	}
	w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="questions-assignment-%d.yaml"`, assignmentID))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(encoded)
}

// importAssignmentQuestions answers POST /assignments/{id}/questions/import. The body is the SRS 7.3 document of
// an assignment, schema_version 3. Everything is validated before anything is written, then applied in
// one transaction: a file with one bad entry changes nothing.
func (a *API) importAssignmentQuestions(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentManager(w, r, user, assignmentID) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBytes)
	data, err := io.ReadAll(r.Body)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "Berkas YAML maksimal 1 MiB.")
			return
		}
		writeError(w, http.StatusBadRequest, "invalid_request", "Body tidak dapat dibaca.")
		return
	}
	questions, err := parseAssignmentDocument(data)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_yaml", err.Error())
		return
	}

	result, err := a.courses.ImportAssignmentQuestions(r.Context(), assignmentID, questions, user.ID)
	var fieldError *courses.ImportFieldError
	if errors.As(err, &fieldError) {
		writeError(w, http.StatusBadRequest, "invalid_yaml", fieldError.Error())
		return
	}
	if writeGradingTimeError(w, err) {
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "import assignment questions", err)
		return
	}
	items := make([]map[string]any, 0, len(result.Questions))
	created, updated := 0, 0
	for _, question := range result.Questions {
		switch question.Action {
		case courses.ImportQuestionCreated:
			created++
		case courses.ImportQuestionUpdated:
			updated++
		}
		items = append(items, map[string]any{
			"question": question.Title, "action": question.Action,
			"test_cases_created": question.TestCasesCreated, "test_cases_updated": question.TestCasesUpdated,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"questions_created": created, "questions_updated": updated, "questions": items,
	})
}

// questionImportTemplate answers GET /question-import-template with the example file of the assignment
// import. It holds no data, but it is a tool for the people who manage assignments only.
func (a *API) questionImportTemplate(w http.ResponseWriter, _ *http.Request, user auth.User) {
	if user.Role != auth.RoleLecturer && user.Role != auth.RoleAdmin {
		writeError(w, http.StatusNotFound, "not_found", "Halaman tidak ditemukan.")
		return
	}
	w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="template-soal.yaml"`)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(assignmentTemplate)
}
