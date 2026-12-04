package api

import (
	"errors"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/language"
	"github.com/jackc/pgx/v5"
)

func (a *API) createAssignment(w http.ResponseWriter, r *http.Request, user auth.User) {
	courseID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Course tidak ditemukan.")
		return
	}
	if !a.requireCourseManager(w, r, user, courseID) {
		return
	}
	request, ok := decodeAssignmentRequest(w, r)
	if !ok {
		return
	}
	kind := courses.KindGraded
	if request.Kind != nil {
		kind = *request.Kind
	}
	schedule := courses.Schedule{
		Kind: kind, DeadlineAt: request.DeadlineAt, LateUntilAt: request.LateUntilAt, MaxAttempts: request.MaxAttempts,
	}
	if err := schedule.Validate(); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_assignment", scheduleMessage)
		return
	}
	if request.ResourceLimit == nil || !request.ResourceLimit.valid() {
		writeError(w, http.StatusBadRequest, "invalid_request", "resource_limit wajib diisi dengan batas sumber daya yang valid.")
		return
	}
	rules := courses.CodeRules{Constructs: []string{}, Names: []string{}}
	if request.CodeRules != nil {
		rules = *request.CodeRules
	}
	lang := language.Default
	if request.Language != nil {
		lang = *request.Language
	}
	assignment, err := a.courses.CreateAssignment(
		r.Context(), courseID, request.Title, request.Description, schedule,
		rules, lang, courses.ResourceLimit{
			CPUTimeMS: request.ResourceLimit.CPUTimeMS, MemoryMB: request.ResourceLimit.MemoryMB,
			MaxProcesses: request.ResourceLimit.MaxProcesses,
			TimeoutS:     request.ResourceLimit.TimeoutS, MaxOutputBytes: request.ResourceLimit.MaxOutputBytes,
			TmpfsSizeMB: request.ResourceLimit.TmpfsSizeMB,
		},
		user.ID,
	)
	if errors.Is(err, courses.ErrCodeRulesNotSupported) {
		writeError(w, http.StatusBadRequest, "invalid_code_rules", codeRulesLanguageMessage)
		return
	}
	if err != nil {
		internalError(w, "create assignment", err)
		return
	}
	writeJSON(w, http.StatusCreated, assignment)
}

func (a *API) listAssignments(w http.ResponseWriter, r *http.Request, user auth.User) {
	page, pageSize, ok := parsePage(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_pagination", "page dan page_size harus bilangan bulat positif; page_size maksimal 100.")
		return
	}
	result, err := a.courses.ListVisibleAssignments(r.Context(), user.Role, user.ID, page, pageSize)
	if err != nil {
		internalError(w, "list assignments", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) getAssignment(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentAccess(w, r, user, assignmentID) {
		return
	}
	assignment, err := a.courses.AssignmentByID(r.Context(), assignmentID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "get assignment", err)
		return
	}
	writeJSON(w, http.StatusOK, assignment)
}

func (a *API) updateAssignment(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentManager(w, r, user, assignmentID) {
		return
	}
	request, ok := decodeAssignmentRequest(w, r)
	if !ok {
		return
	}
	// A request without "kind" keeps the kind and the attempt limit the assignment has; one with "kind"
	// sets both, so a limit that no longer fits the kind is dropped by leaving it out.
	schedule := courses.Schedule{DeadlineAt: request.DeadlineAt, LateUntilAt: request.LateUntilAt}
	if request.Kind != nil {
		schedule.Kind, schedule.MaxAttempts = *request.Kind, request.MaxAttempts
	} else {
		current, err := a.courses.AssignmentByID(r.Context(), assignmentID)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
			return
		}
		if err != nil {
			internalError(w, "get assignment to update", err)
			return
		}
		schedule.Kind, schedule.MaxAttempts = current.Kind, current.MaxAttempts
	}
	if err := schedule.Validate(); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_assignment", scheduleMessage)
		return
	}
	updated, err := a.courses.UpdateAssignment(
		r.Context(), assignmentID, request.Title, request.Description, schedule,
		request.CodeRules, request.Language, user.ID,
	)
	if errors.Is(err, courses.ErrCodeRulesNotSupported) {
		writeError(w, http.StatusBadRequest, "invalid_code_rules", codeRulesLanguageMessage)
		return
	}
	if errors.Is(err, courses.ErrLanguageLocked) {
		writeError(w, http.StatusConflict, "language_locked", "Bahasa tidak dapat diubah setelah ada submission pada assignment ini.")
		return
	}
	if err != nil {
		internalError(w, "update assignment", err)
		return
	}
	if !updated {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	assignment, err := a.courses.AssignmentByID(r.Context(), assignmentID)
	if err != nil {
		internalError(w, "get updated assignment", err)
		return
	}
	writeJSON(w, http.StatusOK, assignment)
}

func (a *API) deleteAssignment(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentManager(w, r, user, assignmentID) {
		return
	}
	deleted, err := a.courses.DeleteAssignment(r.Context(), assignmentID, user.ID)
	if err != nil {
		internalError(w, "delete assignment", err)
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) getResourceLimit(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentAccess(w, r, user, assignmentID) {
		return
	}
	limit, err := a.courses.GetResourceLimit(r.Context(), assignmentID)
	if err != nil {
		internalError(w, "get resource limit", err)
		return
	}
	writeJSON(w, http.StatusOK, limit)
}

func (a *API) putResourceLimit(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentManager(w, r, user, assignmentID) {
		return
	}
	var request resourceLimitRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	if !request.valid() {
		writeError(w, http.StatusBadRequest, "invalid_resource_limit", resourceLimitRulesMessage)
		return
	}

	limit, err := a.courses.UpdateResourceLimit(r.Context(), courses.ResourceLimit{
		AssignmentID: assignmentID, CPUTimeMS: request.CPUTimeMS, MemoryMB: request.MemoryMB,
		MaxProcesses: request.MaxProcesses, TimeoutS: request.TimeoutS,
		MaxOutputBytes: request.MaxOutputBytes, TmpfsSizeMB: request.TmpfsSizeMB,
	}, user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "update resource limit", err)
		return
	}
	writeJSON(w, http.StatusOK, limit)
}

func (a *API) listTestCases(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentAccess(w, r, user, assignmentID) {
		return
	}
	page, pageSize, ok := parsePage(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_pagination", "page dan page_size harus bilangan bulat positif; page_size maksimal 100.")
		return
	}
	includeHidden, err := a.courses.CanManageAssignment(r.Context(), assignmentID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check hidden test-case access", err)
		return
	}
	result, err := a.courses.ListTestCases(r.Context(), assignmentID, includeHidden, page, pageSize)
	if err != nil {
		internalError(w, "list test cases", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) createTestCase(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentManager(w, r, user, assignmentID) {
		return
	}
	request, ok := decodeTestCaseRequest(w, r)
	if !ok {
		return
	}
	testCase, err := a.courses.CreateTestCase(r.Context(), courses.TestCase{
		AssignmentID: assignmentID, ExternalID: request.ExternalID, Input: request.Input,
		ExpectedOutput: request.ExpectedOutput, Weight: request.Weight,
		IsHidden: request.IsHidden, MatchMode: request.MatchMode,
	}, user.ID)
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "test_case_external_id_exists", "ID eksternal test case sudah digunakan pada assignment ini.")
			return
		}
		internalError(w, "create test case", err)
		return
	}
	writeJSON(w, http.StatusCreated, testCase)
}

func (a *API) updateTestCase(w http.ResponseWriter, r *http.Request, user auth.User) {
	testCaseID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Test case tidak ditemukan.")
		return
	}
	allowed, err := a.courses.CanManageTestCase(r.Context(), testCaseID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check test case management access", err)
		return
	}
	if !allowed {
		writeError(w, http.StatusNotFound, "not_found", "Test case tidak ditemukan.")
		return
	}
	request, ok := decodeTestCaseRequest(w, r)
	if !ok {
		return
	}
	updated, found, err := a.courses.UpdateTestCase(r.Context(), courses.TestCase{
		ID: testCaseID, ExternalID: request.ExternalID, Input: request.Input, ExpectedOutput: request.ExpectedOutput,
		Weight: request.Weight, IsHidden: request.IsHidden, MatchMode: request.MatchMode,
	}, user.ID)
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "test_case_external_id_exists", "ID eksternal test case sudah digunakan pada assignment ini.")
			return
		}
		internalError(w, "update test case", err)
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "not_found", "Test case tidak ditemukan.")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (a *API) deleteTestCase(w http.ResponseWriter, r *http.Request, user auth.User) {
	testCaseID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Test case tidak ditemukan.")
		return
	}
	allowed, err := a.courses.CanManageTestCase(r.Context(), testCaseID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check test case management access", err)
		return
	}
	if !allowed {
		writeError(w, http.StatusNotFound, "not_found", "Test case tidak ditemukan.")
		return
	}
	deleted, err := a.courses.DeleteTestCase(r.Context(), testCaseID, user.ID)
	if err != nil {
		internalError(w, "delete test case", err)
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "not_found", "Test case tidak ditemukan.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type assignmentRequest struct {
	Title       string
	Description string
	// Kind and MaxAttempts are nil when the request does not mention them (see updateAssignment).
	Kind        *string
	MaxAttempts *int
	// DeadlineAt and LateUntilAt are nil for an assignment that is always open.
	DeadlineAt    *time.Time
	LateUntilAt   *time.Time
	ResourceLimit *resourceLimitRequest
	// CodeRules is nil when the request does not mention them, which an update reads as "keep".
	CodeRules *courses.CodeRules
	// Language is nil when the request does not mention it: a create then uses the default, an update
	// keeps the current one.
	Language *string
}

func decodeAssignmentRequest(w http.ResponseWriter, r *http.Request) (assignmentRequest, bool) {
	var payload struct {
		Title         string                `json:"title"`
		Description   string                `json:"description"`
		Kind          *string               `json:"kind"`
		MaxAttempts   *int                  `json:"max_attempts"`
		DeadlineAt    *string               `json:"deadline_at"`
		LateUntilAt   *string               `json:"late_until_at"`
		ResourceLimit *resourceLimitRequest `json:"resource_limit"`
		CodeRules     *courses.CodeRules    `json:"code_rules"`
		Language      *string               `json:"language"`
	}
	if !decodeJSON(w, r, &payload) {
		return assignmentRequest{}, false
	}
	payload.Title = strings.TrimSpace(payload.Title)
	deadlineAt, deadlineOK := parseOptionalTime(payload.DeadlineAt)
	lateUntilAt, lateUntilOK := parseOptionalTime(payload.LateUntilAt)
	if payload.Title == "" || strings.ContainsRune(payload.Title, '\x00') ||
		strings.ContainsRune(payload.Description, '\x00') || !deadlineOK || !lateUntilOK {
		writeError(w, http.StatusBadRequest, "invalid_assignment", "Judul wajib diisi; deadline_at dan late_until_at harus berupa waktu RFC3339 atau kosong.")
		return assignmentRequest{}, false
	}
	if payload.Language != nil && !language.Valid(*payload.Language) {
		writeError(w, http.StatusBadRequest, "invalid_language", invalidLanguageMessage())
		return assignmentRequest{}, false
	}
	var rules *courses.CodeRules
	if payload.CodeRules != nil {
		normalized, err := courses.NormalizeCodeRules(*payload.CodeRules)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_code_rules", codeRulesMessage)
			return assignmentRequest{}, false
		}
		rules = &normalized
	}
	return assignmentRequest{
		Title: payload.Title, Description: payload.Description,
		Kind: payload.Kind, MaxAttempts: payload.MaxAttempts,
		DeadlineAt: deadlineAt, LateUntilAt: lateUntilAt, ResourceLimit: payload.ResourceLimit,
		CodeRules: rules, Language: payload.Language,
	}, true
}

// parseOptionalTime reads an RFC3339 time. A missing or empty value is nil and fine; a value that is
// not a time is not ok.
func parseOptionalTime(value *string) (*time.Time, bool) {
	if value == nil || *value == "" {
		return nil, true
	}
	parsed, err := time.Parse(time.RFC3339, *value)
	if err != nil {
		return nil, false
	}
	return &parsed, true
}

// scheduleMessage states the rules that courses.Schedule.Validate enforces.
const scheduleMessage = "kind harus GRADED, PRACTICE atau PRETEST. Assignment GRADED wajib punya deadline_at dan late_until_at. " +
	"deadline_at dan late_until_at diisi bersamaan, dan late_until_at tidak boleh sebelum deadline_at. " +
	"max_attempts (1 sampai 1000) wajib untuk PRETEST dan tidak boleh ada pada jenis lain."

// codeRulesLanguageMessage explains why code rules were refused for an assignment that is not Python.
const codeRulesLanguageMessage = "Aturan kode hanya tersedia untuk assignment Python; kosongkan code_rules atau pilih bahasa Python."

func invalidLanguageMessage() string {
	return "language harus salah satu dari: " + strings.Join(language.Names(), ", ") + "."
}

// codeRulesMessage states the rules that courses.NormalizeCodeRules enforces.
const codeRulesMessage = "code_rules.constructs hanya boleh berisi for, while, comprehension, import; code_rules.names maksimal 20 nama pengenal Python (huruf, angka, garis bawah; maksimal 64 karakter)."

// resourceLimitRulesMessage states the rules that resourceLimitRequest.valid enforces.
const resourceLimitRulesMessage = "Semua batas harus bilangan bulat positif; tmpfs_size_mb + 16 harus <= memory_mb dan 2 * max_output_bytes harus < tmpfs_size_mb * 2^20."

type resourceLimitRequest struct {
	CPUTimeMS      int `json:"cpu_time_ms"`
	MemoryMB       int `json:"memory_mb"`
	MaxProcesses   int `json:"max_processes"`
	TimeoutS       int `json:"timeout_s"`
	MaxOutputBytes int `json:"max_output_bytes"`
	TmpfsSizeMB    int `json:"tmpfs_size_mb"`
}

func (request resourceLimitRequest) valid() bool {
	return validResourceLimit(request.CPUTimeMS, request.MemoryMB, request.MaxProcesses,
		request.TimeoutS, request.MaxOutputBytes, request.TmpfsSizeMB)
}

type testCaseRequest struct {
	ExternalID     string `json:"external_id"`
	Input          string `json:"input"`
	ExpectedOutput string `json:"expected_output"`
	Weight         int    `json:"weight"`
	IsHidden       bool   `json:"is_hidden"`
	MatchMode      string `json:"match_mode"`
}

func decodeTestCaseRequest(w http.ResponseWriter, r *http.Request) (testCaseRequest, bool) {
	var request testCaseRequest
	if !decodeJSON(w, r, &request) {
		return testCaseRequest{}, false
	}
	request.ExternalID = strings.TrimSpace(request.ExternalID)
	if invalidTestCaseField(request.ExternalID, request.Weight, request.MatchMode) != "" {
		writeError(w, http.StatusBadRequest, "invalid_test_case", "external_id tidak boleh mengandung NUL; weight harus bilangan bulat positif dan match_mode harus EXACT atau WHITESPACE_INSENSITIVE.")
		return testCaseRequest{}, false
	}
	return request, true
}

// invalidTestCaseField names the first field of a test case that breaks the rules shared by the JSON
// endpoints and the YAML import, or returns "" when the test case is valid.
func invalidTestCaseField(externalID string, weight int, matchMode string) string {
	switch {
	case strings.ContainsRune(externalID, '\x00'):
		return "external_id"
	case weight <= 0 || weight > math.MaxInt32: // the column is a 32-bit integer
		return "weight"
	case matchMode != "EXACT" && matchMode != "WHITESPACE_INSENSITIVE":
		return "match_mode"
	}
	return ""
}

func validResourceLimit(cpuTimeMS, memoryMB, maxProcesses, timeoutS, maxOutputBytes, tmpfsSizeMB int) bool {
	const maxInt32 = int(math.MaxInt32)
	values := []int{cpuTimeMS, memoryMB, maxProcesses, timeoutS, maxOutputBytes, tmpfsSizeMB}
	for _, value := range values {
		if value <= 0 || value > maxInt32 {
			return false
		}
	}
	return int64(tmpfsSizeMB)+16 <= int64(memoryMB) &&
		2*int64(maxOutputBytes) < int64(tmpfsSizeMB)*(1<<20)
}

func (a *API) requireAssignmentAccess(w http.ResponseWriter, r *http.Request, user auth.User, assignmentID int64) bool {
	allowed, err := a.courses.CanAccessAssignment(r.Context(), assignmentID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check assignment access", err)
		return false
	}
	if !allowed {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return false
	}
	return true
}

func (a *API) requireAssignmentManager(w http.ResponseWriter, r *http.Request, user auth.User, assignmentID int64) bool {
	allowed, err := a.courses.CanManageAssignment(r.Context(), assignmentID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check assignment management access", err)
		return false
	}
	if !allowed {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return false
	}
	return true
}
