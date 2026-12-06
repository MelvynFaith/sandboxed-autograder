package api

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"math"
	"strings"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/language"
	"gopkg.in/yaml.v3"
)

// The schema_versions of the import/export file the API understands (SRS 7.3). The export writes the
// newest one. A later format change bumps it, so an old server refuses a file it would misread.
//
//   - 1: question (title), resource_limit, test_cases.
//   - 2: adds languages and code_rules, so a question can be copied with the languages it accepts and
//     the constructs and names it forbids. A version 1 file is still accepted and leaves both alone.
const (
	testCaseSchemaVersion    = 2
	testCaseSchemaVersionMin = 1
)

// testCaseDocument is the YAML file of SRS 7.3. Its keys are the attribute names of SRS 7.1.
type testCaseDocument struct {
	SchemaVersion *int               `yaml:"schema_version"`
	Question      string             `yaml:"question"`
	Languages     *[]string          `yaml:"languages,omitempty"`
	CodeRules     *yamlCodeRules     `yaml:"code_rules,omitempty"`
	ResourceLimit *yamlResourceLimit `yaml:"resource_limit,omitempty"`
	TestCases     []yamlTestCase     `yaml:"test_cases"`
}

type yamlCodeRules struct {
	Constructs []string `yaml:"constructs"`
	Names      []string `yaml:"names"`
}

type yamlResourceLimit struct {
	CPUTimeMS      int `yaml:"cpu_time_ms"`
	MemoryMB       int `yaml:"memory_mb"`
	TmpfsSizeMB    int `yaml:"tmpfs_size_mb"`
	MaxProcesses   int `yaml:"max_processes"`
	TimeoutS       int `yaml:"timeout_s"`
	MaxOutputBytes int `yaml:"max_output_bytes"`
}

type yamlTestCase struct {
	ExternalID     string `yaml:"external_id"`
	Input          string `yaml:"input"`
	ExpectedOutput string `yaml:"expected_output"`
	Weight         int    `yaml:"weight"`
	IsHidden       bool   `yaml:"is_hidden"`
	MatchMode      string `yaml:"match_mode"`
}

// testCaseImport is a validated import file. Limit, Settings.Languages and Settings.CodeRules are nil
// when the file does not have them.
type testCaseImport struct {
	Limit     *courses.ResourceLimit
	Settings  courses.ImportedQuestion
	TestCases []courses.TestCase
}

// parseTestCaseDocument decodes and validates an import file with the rules of the JSON endpoints
// (invalidTestCaseField, validResourceLimit, language.Normalize, courses.NormalizeCodeRules). The
// returned error text is shown to the lecturer, so it names the offending field.
func parseTestCaseDocument(data []byte) (testCaseImport, error) {
	// Unknown keys are refused rather than ignored: a misspelt "wieght" must not silently import
	// the default weight.
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)
	var document testCaseDocument
	if err := decoder.Decode(&document); err != nil {
		if errors.Is(err, io.EOF) {
			return testCaseImport{}, errors.New("Dokumen YAML kosong.")
		}
		return testCaseImport{}, fmt.Errorf("Dokumen YAML tidak valid: %s", strings.TrimPrefix(err.Error(), "yaml: "))
	}
	if err := decoder.Decode(&yaml.Node{}); !errors.Is(err, io.EOF) {
		return testCaseImport{}, errors.New("Berkas YAML harus berisi satu dokumen.")
	}
	if document.SchemaVersion == nil || *document.SchemaVersion < testCaseSchemaVersionMin ||
		*document.SchemaVersion > testCaseSchemaVersion {
		return testCaseImport{}, fmt.Errorf("schema_version wajib diisi dengan %d sampai %d.", testCaseSchemaVersionMin, testCaseSchemaVersion)
	}

	var settings courses.ImportedQuestion
	if document.Languages != nil || document.CodeRules != nil {
		if *document.SchemaVersion < 2 {
			return testCaseImport{}, errors.New("languages dan code_rules hanya dikenal pada schema_version 2.")
		}
		if document.Languages != nil {
			languages, err := language.Normalize(*document.Languages)
			if err != nil {
				return testCaseImport{}, errors.New(invalidLanguagesMessage(err))
			}
			settings.Languages = languages
		}
		if document.CodeRules != nil {
			rules, err := courses.NormalizeCodeRules(courses.CodeRules{
				Constructs: document.CodeRules.Constructs, Names: document.CodeRules.Names,
			})
			if err != nil {
				return testCaseImport{}, errors.New(codeRulesMessage)
			}
			settings.CodeRules = &rules
		}
		// Both are in the file, so the answer does not depend on the question: refuse it here with
		// the field named. A file with only one of them is judged against the question in the store.
		if settings.Languages != nil && settings.CodeRules != nil {
			if err := courses.CheckRulesForLanguages(settings.Languages, *settings.CodeRules); err != nil {
				return testCaseImport{}, errors.New(codeRulesLanguageMessage)
			}
		}
	}

	var limit *courses.ResourceLimit
	if document.ResourceLimit != nil {
		l := document.ResourceLimit
		fields := []struct {
			name  string
			value int
		}{
			{"cpu_time_ms", l.CPUTimeMS}, {"memory_mb", l.MemoryMB}, {"max_processes", l.MaxProcesses},
			{"timeout_s", l.TimeoutS}, {"max_output_bytes", l.MaxOutputBytes}, {"tmpfs_size_mb", l.TmpfsSizeMB},
		}
		for _, field := range fields {
			if field.value <= 0 || field.value > math.MaxInt32 {
				return testCaseImport{}, fmt.Errorf("resource_limit.%s wajib berupa bilangan bulat positif (maksimal %d).", field.name, math.MaxInt32)
			}
		}
		if !validResourceLimit(l.CPUTimeMS, l.MemoryMB, l.MaxProcesses, l.TimeoutS, l.MaxOutputBytes, l.TmpfsSizeMB) {
			return testCaseImport{}, fmt.Errorf("resource_limit tidak valid: %s", resourceLimitRulesMessage)
		}
		limit = &courses.ResourceLimit{
			CPUTimeMS: l.CPUTimeMS, MemoryMB: l.MemoryMB, MaxProcesses: l.MaxProcesses,
			TimeoutS: l.TimeoutS, MaxOutputBytes: l.MaxOutputBytes, TmpfsSizeMB: l.TmpfsSizeMB,
		}
	}

	testCases := make([]courses.TestCase, 0, len(document.TestCases))
	seen := make(map[string]struct{}, len(document.TestCases))
	for i, entry := range document.TestCases {
		externalID := strings.TrimSpace(entry.ExternalID)
		prefix := fmt.Sprintf("test_cases[%d]", i)
		if externalID == "" {
			return testCaseImport{}, fmt.Errorf("%s.external_id wajib diisi.", prefix)
		}
		if _, dup := seen[externalID]; dup {
			return testCaseImport{}, fmt.Errorf("%s.external_id %q muncul lebih dari satu kali.", prefix, externalID)
		}
		seen[externalID] = struct{}{}
		switch invalidTestCaseField(externalID, entry.Weight, entry.MatchMode) {
		case "external_id":
			return testCaseImport{}, fmt.Errorf("%s.external_id tidak boleh mengandung NUL.", prefix)
		case "weight":
			return testCaseImport{}, fmt.Errorf("%s.weight harus bilangan bulat positif.", prefix)
		case "match_mode":
			return testCaseImport{}, fmt.Errorf("%s.match_mode harus EXACT atau WHITESPACE_INSENSITIVE.", prefix)
		}
		// PostgreSQL text cannot hold NUL; refuse it here instead of failing the whole transaction.
		if strings.ContainsRune(entry.Input, '\x00') {
			return testCaseImport{}, fmt.Errorf("%s.input tidak boleh mengandung NUL.", prefix)
		}
		if strings.ContainsRune(entry.ExpectedOutput, '\x00') {
			return testCaseImport{}, fmt.Errorf("%s.expected_output tidak boleh mengandung NUL.", prefix)
		}
		testCases = append(testCases, courses.TestCase{
			ExternalID: externalID, Input: entry.Input, ExpectedOutput: entry.ExpectedOutput,
			Weight: entry.Weight, IsHidden: entry.IsHidden, MatchMode: entry.MatchMode,
		})
	}
	return testCaseImport{Limit: limit, Settings: settings, TestCases: testCases}, nil
}
