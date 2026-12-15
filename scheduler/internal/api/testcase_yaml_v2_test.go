package api

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

// Tests of schema_version 2 of the question import/export file: the languages and the code rules.

const v2OneCase = "test_cases:\n  - {external_id: tc_new, input: \"a\", expected_output: \"b\", weight: 10, match_mode: EXACT}\n"

// questionSettings holds the languages and code rules stored for a question.
type questionSettings struct {
	languages, constructs, names []string
}

func (f *yamlFixture) settings(t *testing.T, questionID int64) questionSettings {
	t.Helper()
	var s questionSettings
	if err := f.env.pool.QueryRow(t.Context(), `
		SELECT languages, forbidden_constructs, forbidden_names FROM questions WHERE id = $1
	`, questionID).Scan(&s.languages, &s.constructs, &s.names); err != nil {
		t.Fatal(err)
	}
	return s
}

func (f *yamlFixture) setSettings(t *testing.T, questionID int64, s questionSettings) {
	t.Helper()
	if _, err := f.env.pool.Exec(t.Context(), `
		UPDATE questions SET languages = $2, forbidden_constructs = $3, forbidden_names = $4 WHERE id = $1
	`, questionID, s.languages, s.constructs, s.names); err != nil {
		t.Fatal(err)
	}
}

func (f *yamlFixture) assertSettings(t *testing.T, questionID int64, want questionSettings) {
	t.Helper()
	got := f.settings(t, questionID)
	if !slices.Equal(got.languages, want.languages) || !slices.Equal(got.constructs, want.constructs) ||
		!slices.Equal(got.names, want.names) {
		t.Fatalf("question %d has %+v; want %+v", questionID, got, want)
	}
}

// otherQuestion makes a second assignment and returns the path and id of its first question.
func (f *yamlFixture) otherQuestion(t *testing.T, title string) (string, int64) {
	t.Helper()
	_, assignmentPath := f.newAssignment(t, title)
	path := questionOf(t, f.env, assignmentPath)
	var id int64
	if _, err := fmt.Sscanf(path, "/api/v1/questions/%d", &id); err != nil {
		t.Fatal(err)
	}
	return path, id
}

func (f *yamlFixture) cpuLimit(t *testing.T, questionID int64) int {
	t.Helper()
	var cpu int
	if err := f.env.pool.QueryRow(t.Context(), `SELECT cpu_time_ms FROM resource_limits WHERE question_id = $1`, questionID).Scan(&cpu); err != nil {
		t.Fatal(err)
	}
	return cpu
}

func TestYAMLExportCarriesLanguagesAndCodeRules(t *testing.T) {
	f := newYAMLFixture(t)

	f.setSettings(t, f.questionID, questionSettings{
		languages: []string{"python", "typescript"}, constructs: []string{}, names: []string{},
	})
	var document testCaseDocument
	if err := yaml.Unmarshal([]byte(f.export(t, f.questionPath, f.lecturerAccess)), &document); err != nil {
		t.Fatal(err)
	}
	if document.SchemaVersion == nil || *document.SchemaVersion != 2 {
		t.Fatalf("schema_version = %v; want 2", document.SchemaVersion)
	}
	if document.Languages == nil || !slices.Equal(*document.Languages, []string{"python", "typescript"}) {
		t.Fatalf("languages = %v; want python and typescript", document.Languages)
	}
	if document.CodeRules == nil {
		t.Fatal("an empty code_rules must still be written")
	}
	if len(document.CodeRules.Constructs) != 0 || len(document.CodeRules.Names) != 0 {
		t.Fatalf("code_rules = %+v; want empty lists", document.CodeRules)
	}
	body := f.export(t, f.questionPath, f.lecturerAccess)
	for _, want := range []string{"constructs: []", "names: []"} {
		if !strings.Contains(body, want) {
			t.Fatalf("an empty rule list must be written as [], not null; export lacks %q:\n%s", want, body)
		}
	}

	f.setSettings(t, f.questionID, questionSettings{
		languages: []string{"python"}, constructs: []string{"for", "while"}, names: []string{"eval", "exec"},
	})
	document = testCaseDocument{}
	if err := yaml.Unmarshal([]byte(f.export(t, f.questionPath, f.lecturerAccess)), &document); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(*document.Languages, []string{"python"}) ||
		!slices.Equal(document.CodeRules.Constructs, []string{"for", "while"}) ||
		!slices.Equal(document.CodeRules.Names, []string{"eval", "exec"}) {
		t.Fatalf("export = %+v / %+v; want python, for+while, eval+exec", *document.Languages, document.CodeRules)
	}
}

// Exporting a question and importing the file into another one copies its languages and code rules, and
// the second import of the same file changes nothing and writes nothing.
func TestYAMLRoundTripCopiesLanguagesAndCodeRules(t *testing.T) {
	f := newYAMLFixture(t)
	other, otherID := f.otherQuestion(t, "Salinan")
	multi, multiID := f.otherQuestion(t, "Banyak bahasa")

	// A question with rules, copied into a Python question that has none.
	rules := questionSettings{languages: []string{"python"}, constructs: []string{"for", "import"}, names: []string{"eval", "exec"}}
	f.setSettings(t, f.questionID, rules)
	withRules := f.export(t, f.questionPath, f.lecturerAccess)
	updatedBefore, importedBefore := auditCount(t, f.env, "QUESTION_UPDATED"), auditCount(t, f.env, "TESTCASES_IMPORTED")

	status, payload := f.importYAML(t, other, withRules, f.lecturerAccess)
	if status != http.StatusOK || payload["languages_changed"] != false || payload["code_rules_changed"] != true {
		t.Fatalf("import = %d, %#v; want languages_changed false, code_rules_changed true", status, payload)
	}
	f.assertSettings(t, otherID, rules)
	if n := auditCount(t, f.env, "QUESTION_UPDATED") - updatedBefore; n != 1 {
		t.Fatalf("the import wrote %d QUESTION_UPDATED rows; want 1", n)
	}
	var source, changed string
	if err := f.env.pool.QueryRow(t.Context(), `
		SELECT detail::jsonb ->> 'source', detail::jsonb ->> 'code_rules_changed' FROM audit_logs
		WHERE event_type = 'QUESTION_UPDATED' ORDER BY id DESC LIMIT 1
	`).Scan(&source, &changed); err != nil {
		t.Fatal(err)
	}
	if source != "yaml_import" || changed != "true" {
		t.Fatalf("QUESTION_UPDATED detail has source %q and code_rules_changed %q; want yaml_import and true", source, changed)
	}
	if err := f.env.pool.QueryRow(t.Context(), `
		SELECT detail::jsonb ->> 'languages_changed' || ',' || (detail::jsonb ->> 'code_rules_changed')
		FROM audit_logs WHERE event_type = 'TESTCASES_IMPORTED' ORDER BY id DESC LIMIT 1
	`).Scan(&changed); err != nil {
		t.Fatal(err)
	}
	if changed != "false,true" {
		t.Fatalf("TESTCASES_IMPORTED detail has languages_changed,code_rules_changed = %q; want false,true", changed)
	}

	updatedAfter, importedAfter := auditCount(t, f.env, "QUESTION_UPDATED"), auditCount(t, f.env, "TESTCASES_IMPORTED")
	status, payload = f.importYAML(t, other, withRules, f.lecturerAccess)
	if status != http.StatusOK || payload["created"] != float64(0) || payload["updated"] != float64(0) ||
		payload["languages_changed"] != false || payload["code_rules_changed"] != false {
		t.Fatalf("second import = %d, %#v; want nothing changed", status, payload)
	}
	if auditCount(t, f.env, "QUESTION_UPDATED") != updatedAfter || auditCount(t, f.env, "TESTCASES_IMPORTED") != importedAfter {
		t.Fatal("an import that changes nothing wrote an audit row")
	}
	if importedAfter-importedBefore != 1 {
		t.Fatalf("the first import wrote %d TESTCASES_IMPORTED rows; want 1", importedAfter-importedBefore)
	}

	// A question with several languages, copied into a Python question: the languages change, and the
	// rules the target had before are replaced by the file's empty ones.
	f.setSettings(t, f.questionID, questionSettings{
		languages: []string{"python", "javascript", "typescript"}, constructs: []string{}, names: []string{},
	})
	status, payload = f.importYAML(t, multi, f.export(t, f.questionPath, f.lecturerAccess), f.lecturerAccess)
	if status != http.StatusOK || payload["languages_changed"] != true || payload["code_rules_changed"] != false {
		t.Fatalf("import of several languages = %d, %#v", status, payload)
	}
	f.assertSettings(t, multiID, questionSettings{
		languages: []string{"python", "javascript", "typescript"}, constructs: []string{}, names: []string{},
	})
	// The file also moves the rules-bearing target to several languages and drops its rules.
	status, payload = f.importYAML(t, other, f.export(t, f.questionPath, f.lecturerAccess), f.lecturerAccess)
	if status != http.StatusOK || payload["languages_changed"] != true || payload["code_rules_changed"] != true {
		t.Fatalf("import over a question that had rules = %d, %#v; want both changed", status, payload)
	}
	f.assertSettings(t, otherID, questionSettings{
		languages: []string{"python", "javascript", "typescript"}, constructs: []string{}, names: []string{},
	})
}

// A version 1 file has neither key, so it leaves the languages and rules of the question alone.
func TestImportVersion1LeavesLanguagesAndCodeRulesAlone(t *testing.T) {
	f := newYAMLFixture(t)
	rules := questionSettings{languages: []string{"python"}, constructs: []string{"while"}, names: []string{"eval"}}
	f.setSettings(t, f.questionID, rules)

	status, payload := f.importYAML(t, f.questionPath, "schema_version: 1\n"+v2OneCase, f.lecturerAccess)
	if status != http.StatusOK || payload["created"] != float64(1) ||
		payload["languages_changed"] != false || payload["code_rules_changed"] != false {
		t.Fatalf("version 1 import = %d, %#v", status, payload)
	}
	f.assertSettings(t, f.questionID, rules)

	// So does a version 2 file that names neither.
	status, payload = f.importYAML(t, f.questionPath, "schema_version: 2\n"+strings.ReplaceAll(v2OneCase, "tc_new", "tc_two"), f.lecturerAccess)
	if status != http.StatusOK || payload["created"] != float64(1) {
		t.Fatalf("version 2 import without the keys = %d, %#v", status, payload)
	}
	f.assertSettings(t, f.questionID, rules)
}

func TestImportRefusesInvalidSettings(t *testing.T) {
	f := newYAMLFixture(t)
	before := f.settings(t, f.questionID)
	tests := []struct {
		name     string
		document string
		field    string
	}{
		{"languages in a version 1 file", "schema_version: 1\nlanguages: [python]\n", "schema_version 2"},
		{"code_rules in a version 1 file", "schema_version: 1\ncode_rules: {constructs: [], names: []}\n", "schema_version 2"},
		{"unknown language", "schema_version: 2\nlanguages: [cobol]\n", "languages"},
		{"no language", "schema_version: 2\nlanguages: []\n", "minimal satu"},
		{"language as text", "schema_version: 2\nlanguages: python\n", "line 2"},
		{"unknown construct", "schema_version: 2\ncode_rules: {constructs: [goto], names: []}\n", "code_rules"},
		{"bad name", "schema_version: 2\ncode_rules: {constructs: [], names: [\"1abc\"]}\n", "code_rules"},
		{"unknown code_rules key", "schema_version: 2\ncode_rules: {construct: [for]}\n", "construct"},
		{"code rules with another language in the same file", "schema_version: 2\nlanguages: [javascript]\ncode_rules: {constructs: [for], names: []}\n", "Aturan kode"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			status, payload := f.importYAML(t, f.questionPath, test.document+v2OneCase, f.lecturerAccess)
			if status != http.StatusBadRequest {
				t.Fatalf("status = %d, %#v; want 400", status, payload)
			}
			assertError(t, payload, "invalid_yaml")
			if message := errorMessage(t, payload); !strings.Contains(message, test.field) {
				t.Fatalf("message %q does not contain %q", message, test.field)
			}
		})
	}
	f.assertSettings(t, f.questionID, before)
	if _, exists := f.storedCases(t, f.questionID)["tc_new"]; exists {
		t.Fatal("a refused file created a test case")
	}
}

// Whether the rules fit the languages depends on the question when the file names only one of them: the
// store decides, and a refusal leaves the limit and the test cases of the same file unapplied.
func TestImportSettingsAreAllOrNothing(t *testing.T) {
	f := newYAMLFixture(t)
	limit := "resource_limit: {cpu_time_ms: 9000, memory_mb: 64, tmpfs_size_mb: 32, max_processes: 5, timeout_s: 5, max_output_bytes: 1048576}\n"
	cpuBefore := f.cpuLimit(t, f.questionID)

	t.Run("rules for a question that has several languages", func(t *testing.T) {
		multi := questionSettings{languages: []string{"python", "javascript"}, constructs: []string{}, names: []string{}}
		f.setSettings(t, f.questionID, multi)
		status, payload := f.importYAML(t, f.questionPath,
			"schema_version: 2\ncode_rules: {constructs: [for], names: []}\n"+limit+v2OneCase, f.lecturerAccess)
		if status != http.StatusBadRequest {
			t.Fatalf("status = %d, %#v; want 400", status, payload)
		}
		assertError(t, payload, "invalid_code_rules")
		f.assertSettings(t, f.questionID, multi)
		if f.cpuLimit(t, f.questionID) != cpuBefore {
			t.Fatal("the resource limit of a refused file was applied")
		}
		if _, exists := f.storedCases(t, f.questionID)["tc_new"]; exists {
			t.Fatal("the test case of a refused file was created")
		}
	})

	t.Run("another language for a question that has rules", func(t *testing.T) {
		rules := questionSettings{languages: []string{"python"}, constructs: []string{"for"}, names: []string{}}
		f.setSettings(t, f.questionID, rules)
		status, payload := f.importYAML(t, f.questionPath, "schema_version: 2\nlanguages: [javascript]\n"+limit+v2OneCase, f.lecturerAccess)
		if status != http.StatusBadRequest {
			t.Fatalf("status = %d, %#v; want 400", status, payload)
		}
		assertError(t, payload, "invalid_code_rules")
		f.assertSettings(t, f.questionID, rules)
		if f.cpuLimit(t, f.questionID) != cpuBefore {
			t.Fatal("the resource limit of a refused file was applied")
		}

		// The same file with the rules cleared is fine, and applies everything.
		status, payload = f.importYAML(t, f.questionPath,
			"schema_version: 2\nlanguages: [javascript]\ncode_rules: {constructs: [], names: []}\n"+limit+v2OneCase, f.lecturerAccess)
		if status != http.StatusOK || payload["languages_changed"] != true || payload["code_rules_changed"] != true || payload["created"] != float64(1) {
			t.Fatalf("import with the rules cleared = %d, %#v", status, payload)
		}
		f.assertSettings(t, f.questionID, questionSettings{languages: []string{"javascript"}, constructs: []string{}, names: []string{}})
		if f.cpuLimit(t, f.questionID) != 9000 {
			t.Fatal("the resource limit was not applied")
		}
	})
}

// The access rules of the import do not change with the new keys: a student gets 404 and nothing moves.
func TestImportSettingsRequireAManager(t *testing.T) {
	f := newYAMLFixture(t)
	before := f.settings(t, f.questionID)
	document := "schema_version: 2\nlanguages: [javascript]\n" + v2OneCase
	for name, token := range map[string]string{"student": f.studentAccess, "other lecturer": f.otherLecturerAccess} {
		if status, payload := f.importYAML(t, f.questionPath, document, token); status != http.StatusNotFound {
			t.Errorf("%s: status = %d, %#v; want 404", name, status, payload)
		}
	}
	f.assertSettings(t, f.questionID, before)
	if status, payload := f.importYAML(t, f.questionPath, document, f.adminAccess); status != http.StatusOK || payload["languages_changed"] != true {
		t.Fatalf("admin import = %d, %#v; want 200", status, payload)
	}
}
