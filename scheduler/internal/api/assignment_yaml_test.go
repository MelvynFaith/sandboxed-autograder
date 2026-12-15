package api

import (
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

// Tests of the import and export of a whole assignment (schema_version 3).

type storedQuestion struct {
	ID          int64
	Position    int
	Title       string
	Description string
	Languages   []string
	IsDeleted   bool
}

func (f *yamlFixture) questions(t *testing.T, assignmentID int64) []storedQuestion {
	t.Helper()
	rows, err := f.env.pool.Query(t.Context(), `
		SELECT id, position, title, description, languages, is_deleted
		FROM questions WHERE assignment_id = $1 ORDER BY position
	`, assignmentID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []storedQuestion
	for rows.Next() {
		var q storedQuestion
		if err := rows.Scan(&q.ID, &q.Position, &q.Title, &q.Description, &q.Languages, &q.IsDeleted); err != nil {
			t.Fatal(err)
		}
		out = append(out, q)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}

func (f *yamlFixture) questionByTitle(t *testing.T, assignmentID int64, title string) storedQuestion {
	t.Helper()
	for _, q := range f.questions(t, assignmentID) {
		if q.Title == title && !q.IsDeleted {
			return q
		}
	}
	t.Fatalf("assignment %d has no question %q", assignmentID, title)
	return storedQuestion{}
}

func (f *yamlFixture) exportAssignment(t *testing.T, path, token string) string {
	t.Helper()
	response, body := f.rawRequest(t, http.MethodGet, path+"/questions/export", "", token)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("export %s = %d, %s", path, response.StatusCode, body)
	}
	return body
}

func (f *yamlFixture) importAssignment(t *testing.T, path, document, token string) (int, map[string]any) {
	t.Helper()
	response, body := f.rawRequest(t, http.MethodPost, path+"/questions/import", document, token)
	payload := map[string]any{}
	if err := json.Unmarshal([]byte(body), &payload); err != nil {
		t.Fatalf("decode import answer (status %d): %v: %q", response.StatusCode, err, body)
	}
	return response.StatusCode, payload
}

const twoQuestionFile = `schema_version: 3
assignment: Remark
questions:
  - question: Faktorial
    description: |
      Cetak n!.
    languages: [python]
    code_rules: {constructs: [for], names: [math]}
    resource_limit: {cpu_time_ms: 1000, memory_mb: 128, tmpfs_size_mb: 32, max_processes: 8, timeout_s: 5, max_output_bytes: 65536}
    test_cases:
      - {external_id: tc_01, input: "5\n", expected_output: "120\n", weight: 60, is_hidden: false, match_mode: EXACT}
      - {external_id: tc_02, input: "0\n", expected_output: "1\n", weight: 40, is_hidden: true, match_mode: EXACT}
  - question: Fibonacci
    description: Cetak F(n).
    languages: [python, javascript]
    resource_limit: {cpu_time_ms: 2000, memory_mb: 256, tmpfs_size_mb: 32, max_processes: 16, timeout_s: 10, max_output_bytes: 65536}
    test_cases:
      - {external_id: tc_01, input: "10\n", expected_output: "55\n", weight: 100, is_hidden: false, match_mode: EXACT}
`

func TestAssignmentTemplateIsAFileTheServerAccepts(t *testing.T) {
	questions, err := parseAssignmentDocument(assignmentTemplate)
	if err != nil {
		t.Fatalf("the template is refused: %v", err)
	}
	if len(questions) != 2 {
		t.Fatalf("template has %d questions; want 2", len(questions))
	}
	for _, q := range questions {
		if q.Description == nil || len(q.Languages) == 0 || q.Limit == nil || len(q.TestCases) == 0 {
			t.Fatalf("question %q of the template cannot create a question: %+v", q.Title, q)
		}
	}

	f := newYAMLFixture(t)
	status, result := f.importAssignment(t, f.assignmentPath, string(assignmentTemplate), f.lecturerAccess)
	if status != http.StatusOK || result["questions_created"] != float64(2) {
		t.Fatalf("import of the template = %d, %#v", status, result)
	}
}

func TestAssignmentImportCreatesQuestionsInFileOrder(t *testing.T) {
	f := newYAMLFixture(t)
	before := f.questions(t, f.assignmentID)

	status, result := f.importAssignment(t, f.assignmentPath, twoQuestionFile, f.lecturerAccess)
	if status != http.StatusOK {
		t.Fatalf("import = %d, %#v", status, result)
	}
	if result["questions_created"] != float64(2) || result["questions_updated"] != float64(0) {
		t.Fatalf("result = %#v", result)
	}
	after := f.questions(t, f.assignmentID)
	if len(after) != len(before)+2 {
		t.Fatalf("assignment has %d questions; want %d", len(after), len(before)+2)
	}
	faktorial, fibonacci := after[len(after)-2], after[len(after)-1]
	if faktorial.Title != "Faktorial" || fibonacci.Title != "Fibonacci" || faktorial.Position >= fibonacci.Position {
		t.Fatalf("new questions are %+v and %+v", faktorial, fibonacci)
	}
	if faktorial.Position <= before[len(before)-1].Position {
		t.Fatalf("a new question was not placed after the last one: %+v", faktorial)
	}
	if strings.TrimSpace(faktorial.Description) != "Cetak n!." || !slices.Equal(fibonacci.Languages, []string{"python", "javascript"}) {
		t.Fatalf("stored questions: %+v, %+v", faktorial, fibonacci)
	}
	f.assertSettings(t, faktorial.ID, questionSettings{
		languages: []string{"python"}, constructs: []string{"for"}, names: []string{"math"},
	})
	cases := f.storedCases(t, faktorial.ID)
	if len(cases) != 2 || cases["tc_02"].Weight != 40 || !cases["tc_02"].IsHidden {
		t.Fatalf("stored test cases: %+v", cases)
	}
	if cpu := f.cpuLimit(t, fibonacci.ID); cpu != 2000 {
		t.Fatalf("fibonacci cpu_time_ms = %d; want 2000", cpu)
	}
}

func TestAssignmentImportUpdatesByTitleAndIsIdempotent(t *testing.T) {
	f := newYAMLFixture(t)
	if status, result := f.importAssignment(t, f.assignmentPath, twoQuestionFile, f.lecturerAccess); status != http.StatusOK {
		t.Fatalf("first import = %d, %#v", status, result)
	}
	faktorial := f.questionByTitle(t, f.assignmentID, "Faktorial")
	count := len(f.questions(t, f.assignmentID))

	// The same file again changes nothing.
	status, result := f.importAssignment(t, f.assignmentPath, twoQuestionFile, f.lecturerAccess)
	if status != http.StatusOK || result["questions_created"] != float64(0) || result["questions_updated"] != float64(0) {
		t.Fatalf("second import = %d, %#v", status, result)
	}
	for _, item := range result["questions"].([]any) {
		if item.(map[string]any)["action"] != "unchanged" {
			t.Fatalf("a repeated file reported %#v", item)
		}
	}

	// A new weight, a new test case and a new description are applied to the same question.
	changed := strings.Replace(twoQuestionFile, "weight: 60", "weight: 70", 1)
	changed = strings.Replace(changed, "      Cetak n!.\n", "      Cetak n! untuk 0 <= n <= 12.\n", 1)
	changed = strings.Replace(changed,
		"  - question: Fibonacci",
		"      - {external_id: tc_03, input: \"3\\n\", expected_output: \"6\\n\", weight: 5, is_hidden: false, match_mode: EXACT}\n  - question: Fibonacci", 1)
	status, result = f.importAssignment(t, f.assignmentPath, changed, f.lecturerAccess)
	if status != http.StatusOK || result["questions_updated"] != float64(1) || result["questions_created"] != float64(0) {
		t.Fatalf("changed import = %d, %#v", status, result)
	}
	first := result["questions"].([]any)[0].(map[string]any)
	if first["action"] != "updated" || first["test_cases_created"] != float64(1) || first["test_cases_updated"] != float64(1) {
		t.Fatalf("first question result = %#v", first)
	}
	if got := f.questionByTitle(t, f.assignmentID, "Faktorial"); got.ID != faktorial.ID ||
		strings.TrimSpace(got.Description) != "Cetak n! untuk 0 <= n <= 12." {
		t.Fatalf("question after the update: %+v", got)
	}
	if cases := f.storedCases(t, faktorial.ID); len(cases) != 3 || cases["tc_01"].Weight != 70 {
		t.Fatalf("test cases after the update: %+v", cases)
	}
	if len(f.questions(t, f.assignmentID)) != count {
		t.Fatal("an update created a question")
	}
}

func TestAssignmentImportLeavesOtherQuestionsAlone(t *testing.T) {
	f := newYAMLFixture(t)
	before := f.questions(t, f.assignmentID)
	if status, result := f.importAssignment(t, f.assignmentPath, twoQuestionFile, f.lecturerAccess); status != http.StatusOK {
		t.Fatalf("import = %d, %#v", status, result)
	}
	for _, q := range before {
		if got := f.questionByTitle(t, f.assignmentID, q.Title); got.Description != q.Description {
			t.Fatalf("question %q changed: %+v -> %+v", q.Title, q, got)
		}
	}
}

func TestAssignmentImportChangesNothingWhenOneEntryIsBad(t *testing.T) {
	f := newYAMLFixture(t)
	count := len(f.questions(t, f.assignmentID))
	// The second question is new and has no resource_limit: only the store can know that, after the
	// first one has been created inside the same transaction.
	document := `schema_version: 3
questions:
  - question: Baru
    description: x
    languages: [python]
    resource_limit: {cpu_time_ms: 1000, memory_mb: 128, tmpfs_size_mb: 32, max_processes: 8, timeout_s: 5, max_output_bytes: 65536}
    test_cases: []
  - question: Tanpa batas
    description: y
    languages: [python]
    test_cases: []
`
	status, result := f.importAssignment(t, f.assignmentPath, document, f.lecturerAccess)
	if status != http.StatusBadRequest || result["error"].(map[string]any)["code"] != "invalid_yaml" {
		t.Fatalf("import = %d, %#v", status, result)
	}
	message := result["error"].(map[string]any)["message"].(string)
	if !strings.Contains(message, "questions[1]") || !strings.Contains(message, "Tanpa batas") || !strings.Contains(message, "resource_limit") {
		t.Fatalf("the message does not name the entry and the field: %q", message)
	}
	if len(f.questions(t, f.assignmentID)) != count {
		t.Fatal("a file with a bad entry still created a question")
	}
}

func TestAssignmentImportRefusesBadFiles(t *testing.T) {
	f := newYAMLFixture(t)
	count := len(f.questions(t, f.assignmentID))
	limit := "resource_limit: {cpu_time_ms: 1000, memory_mb: 128, tmpfs_size_mb: 32, max_processes: 8, timeout_s: 5, max_output_bytes: 65536}"
	cases := []struct{ name, document, want string }{
		{"version 2", "schema_version: 2\nquestions: []\n", "schema_version"},
		{"no version", "questions: []\n", "schema_version"},
		{"no questions", "schema_version: 3\nquestions: []\n", "minimal satu soal"},
		{"unknown key", "schema_version: 3\nquestions:\n  - {question: A, wieght: 1, test_cases: []}\n", "wieght"},
		{"a single-question file", "schema_version: 2\nquestion: A\ntest_cases: []\n", "question"},
		{"empty title", "schema_version: 3\nquestions:\n  - {question: '  ', test_cases: []}\n", "questions[0].question"},
		{"repeated title", "schema_version: 3\nquestions:\n  - {question: A, test_cases: []}\n  - {question: ' A ', test_cases: []}\n", "lebih dari satu kali"},
		{"rules with JavaScript", "schema_version: 3\nquestions:\n  - question: A\n    description: d\n    languages: [python, javascript]\n    code_rules: {constructs: [for], names: []}\n    " + limit + "\n    test_cases: []\n", "Python satu-satunya"},
		{"bad language", "schema_version: 3\nquestions:\n  - question: A\n    description: d\n    languages: [cobol]\n    " + limit + "\n    test_cases: []\n", "questions[0]"},
		{"bad limit", "schema_version: 3\nquestions:\n  - question: A\n    description: d\n    languages: [python]\n    resource_limit: {cpu_time_ms: 0, memory_mb: 128, tmpfs_size_mb: 32, max_processes: 8, timeout_s: 5, max_output_bytes: 65536}\n    test_cases: []\n", "resource_limit.cpu_time_ms"},
		{"bad weight", "schema_version: 3\nquestions:\n  - question: A\n    test_cases:\n      - {external_id: t, input: a, expected_output: b, weight: 0, match_mode: EXACT}\n", "test_cases[0].weight"},
		{"new question without description", "schema_version: 3\nquestions:\n  - question: Baru\n    languages: [python]\n    " + limit + "\n    test_cases: []\n", "description"},
		{"two documents", "schema_version: 3\nquestions: []\n---\nschema_version: 3\n", "satu dokumen"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			status, result := f.importAssignment(t, f.assignmentPath, tc.document, f.lecturerAccess)
			if status != http.StatusBadRequest {
				t.Fatalf("status = %d, %#v", status, result)
			}
			if message := result["error"].(map[string]any)["message"].(string); !strings.Contains(message, tc.want) {
				t.Fatalf("message %q does not mention %q", message, tc.want)
			}
		})
	}
	if len(f.questions(t, f.assignmentID)) != count {
		t.Fatal("a refused file created a question")
	}
}

func TestAssignmentImportRefusesATitleTwoQuestionsShare(t *testing.T) {
	f := newYAMLFixture(t)
	for range 2 {
		if _, err := f.env.pool.Exec(t.Context(), `
			INSERT INTO questions (assignment_id, position, title, description, languages)
			VALUES ($1, (SELECT max(position) + 1 FROM questions WHERE assignment_id = $1), 'Kembar', 'd', '{python}')
		`, f.assignmentID); err != nil {
			t.Fatal(err)
		}
	}
	status, result := f.importAssignment(t, f.assignmentPath, "schema_version: 3\nquestions:\n  - {question: Kembar, test_cases: []}\n", f.lecturerAccess)
	if status != http.StatusBadRequest || !strings.Contains(result["error"].(map[string]any)["message"].(string), "lebih dari satu soal") {
		t.Fatalf("import = %d, %#v", status, result)
	}
}

func TestAssignmentExportRoundTripsIntoAnotherAssignment(t *testing.T) {
	f := newYAMLFixture(t)
	if status, result := f.importAssignment(t, f.assignmentPath, twoQuestionFile, f.lecturerAccess); status != http.StatusOK {
		t.Fatalf("import = %d, %#v", status, result)
	}
	exported := f.exportAssignment(t, f.assignmentPath, f.lecturerAccess)

	var document assignmentDocument
	if err := yaml.Unmarshal([]byte(exported), &document); err != nil {
		t.Fatal(err)
	}
	if document.SchemaVersion == nil || *document.SchemaVersion != 3 || document.Assignment != "Rekursi" {
		t.Fatalf("export header: %+v", document)
	}
	stored := f.questions(t, f.assignmentID)
	if len(document.Questions) != len(stored) {
		t.Fatalf("export has %d questions; the assignment has %d", len(document.Questions), len(stored))
	}
	for i, q := range document.Questions {
		if q.Question != stored[i].Title || q.Description == nil || q.Languages == nil || q.ResourceLimit == nil || q.CodeRules == nil {
			t.Fatalf("exported question %d is incomplete: %+v", i, q)
		}
	}
	var hidden bool
	for _, q := range document.Questions {
		for _, tc := range q.TestCases {
			hidden = hidden || tc.IsHidden
		}
	}
	if !hidden {
		t.Fatal("the export left out the hidden test cases")
	}

	// What was exported imports into an assignment of its own without a single refusal.
	otherID, otherPath := f.newAssignment(t, "Salinan")
	status, result := f.importAssignment(t, otherPath, exported, f.lecturerAccess)
	if status != http.StatusOK {
		t.Fatalf("import of the export = %d, %#v", status, result)
	}
	copied := f.questionByTitle(t, otherID, "Fibonacci")
	if !slices.Equal(copied.Languages, []string{"python", "javascript"}) || f.cpuLimit(t, copied.ID) != 2000 {
		t.Fatalf("copied question: %+v", copied)
	}
}

func TestAssignmentYAMLAccess(t *testing.T) {
	f := newYAMLFixture(t)
	for _, token := range []string{f.studentAccess, f.otherLecturerAccess, f.otherStudentAccess} {
		if response, _ := f.rawRequest(t, http.MethodGet, f.assignmentPath+"/questions/export", "", token); response.StatusCode != http.StatusNotFound {
			t.Fatalf("export by an outsider = %d; want 404", response.StatusCode)
		}
		if status, _ := f.importAssignment(t, f.assignmentPath, twoQuestionFile, token); status != http.StatusNotFound {
			t.Fatalf("import by an outsider = %d; want 404", status)
		}
	}
	if response, _ := f.rawRequest(t, http.MethodGet, f.assignmentPath+"/questions/export", "", ""); response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("export without a token = %d; want 401", response.StatusCode)
	}
	if status, result := f.importAssignment(t, f.assignmentPath, twoQuestionFile, f.adminAccess); status != http.StatusOK {
		t.Fatalf("import by an admin = %d, %#v", status, result)
	}
	if response, _ := f.rawRequest(t, http.MethodGet, "/api/v1/assignments/999999/questions/export", "", f.adminAccess); response.StatusCode != http.StatusNotFound {
		t.Fatalf("export of a missing assignment = %d; want 404", response.StatusCode)
	}
	if len(f.questions(t, f.assignmentID)) < 3 {
		t.Fatal("the admin's import did not apply")
	}
}

func TestQuestionImportTemplateIsForStaffOnly(t *testing.T) {
	f := newYAMLFixture(t)
	for _, token := range []string{f.lecturerAccess, f.adminAccess} {
		response, body := f.rawRequest(t, http.MethodGet, "/api/v1/question-import-template", "", token)
		if response.StatusCode != http.StatusOK || !strings.HasPrefix(response.Header.Get("Content-Type"), "application/yaml") ||
			!strings.Contains(body, "schema_version: 3") {
			t.Fatalf("template = %d %q, %.40q", response.StatusCode, response.Header.Get("Content-Type"), body)
		}
	}
	if response, _ := f.rawRequest(t, http.MethodGet, "/api/v1/question-import-template", "", f.studentAccess); response.StatusCode != http.StatusNotFound {
		t.Fatalf("template for a student = %d; want 404", response.StatusCode)
	}
	if response, _ := f.rawRequest(t, http.MethodGet, "/api/v1/question-import-template", "", ""); response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("template without a token = %d; want 401", response.StatusCode)
	}
}
