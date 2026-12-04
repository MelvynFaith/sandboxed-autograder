package api

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"math"
	"strings"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"gopkg.in/yaml.v3"
)

// testCaseSchemaVersion is the only schema_version of the import/export file the API understands
// (SRS 7.3). A later format change bumps it, so an old server refuses a file it would misread.
const testCaseSchemaVersion = 1

// testCaseDocument is the YAML file of SRS 7.3. Its keys are the attribute names of SRS 7.1.
type testCaseDocument struct {
	SchemaVersion *int               `yaml:"schema_version"`
	Question      string             `yaml:"question"`
	ResourceLimit *yamlResourceLimit `yaml:"resource_limit,omitempty"`
	TestCases     []yamlTestCase     `yaml:"test_cases"`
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

// parseTestCaseDocument decodes and validates an import file with the rules of the JSON endpoints
// (invalidTestCaseField, validResourceLimit). The returned error text is shown to the lecturer, so
// it names the offending field. The resource limit is nil when the file has none.
func parseTestCaseDocument(data []byte) (*courses.ResourceLimit, []courses.TestCase, error) {
	// Unknown keys are refused rather than ignored: a misspelt "wieght" must not silently import
	// the default weight.
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)
	var document testCaseDocument
	if err := decoder.Decode(&document); err != nil {
		if errors.Is(err, io.EOF) {
			return nil, nil, errors.New("Dokumen YAML kosong.")
		}
		return nil, nil, fmt.Errorf("Dokumen YAML tidak valid: %s", strings.TrimPrefix(err.Error(), "yaml: "))
	}
	if err := decoder.Decode(&yaml.Node{}); !errors.Is(err, io.EOF) {
		return nil, nil, errors.New("Berkas YAML harus berisi satu dokumen.")
	}
	if document.SchemaVersion == nil || *document.SchemaVersion != testCaseSchemaVersion {
		return nil, nil, fmt.Errorf("schema_version wajib diisi dan harus bernilai %d.", testCaseSchemaVersion)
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
				return nil, nil, fmt.Errorf("resource_limit.%s wajib berupa bilangan bulat positif (maksimal %d).", field.name, math.MaxInt32)
			}
		}
		if !validResourceLimit(l.CPUTimeMS, l.MemoryMB, l.MaxProcesses, l.TimeoutS, l.MaxOutputBytes, l.TmpfsSizeMB) {
			return nil, nil, fmt.Errorf("resource_limit tidak valid: %s", resourceLimitRulesMessage)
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
			return nil, nil, fmt.Errorf("%s.external_id wajib diisi.", prefix)
		}
		if _, dup := seen[externalID]; dup {
			return nil, nil, fmt.Errorf("%s.external_id %q muncul lebih dari satu kali.", prefix, externalID)
		}
		seen[externalID] = struct{}{}
		switch invalidTestCaseField(externalID, entry.Weight, entry.MatchMode) {
		case "external_id":
			return nil, nil, fmt.Errorf("%s.external_id tidak boleh mengandung NUL.", prefix)
		case "weight":
			return nil, nil, fmt.Errorf("%s.weight harus bilangan bulat positif.", prefix)
		case "match_mode":
			return nil, nil, fmt.Errorf("%s.match_mode harus EXACT atau WHITESPACE_INSENSITIVE.", prefix)
		}
		// PostgreSQL text cannot hold NUL; refuse it here instead of failing the whole transaction.
		if strings.ContainsRune(entry.Input, '\x00') {
			return nil, nil, fmt.Errorf("%s.input tidak boleh mengandung NUL.", prefix)
		}
		if strings.ContainsRune(entry.ExpectedOutput, '\x00') {
			return nil, nil, fmt.Errorf("%s.expected_output tidak boleh mengandung NUL.", prefix)
		}
		testCases = append(testCases, courses.TestCase{
			ExternalID: externalID, Input: entry.Input, ExpectedOutput: entry.ExpectedOutput,
			Weight: entry.Weight, IsHidden: entry.IsHidden, MatchMode: entry.MatchMode,
		})
	}
	return limit, testCases, nil
}
