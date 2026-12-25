package api

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/language"
	"github.com/jackc/pgx/v5"
	"gopkg.in/yaml.v3"
)

// questionNotFound is the answer for a question the caller may not see or that does not exist. It is
// the same for both, so a student cannot tell whether another course has such a question (404, not 403).
func questionNotFound(w http.ResponseWriter) {
	writeError(w, http.StatusNotFound, "not_found", "Soal tidak ditemukan.")
}

// requireQuestionAccess answers 404 unless the caller may see the question.
func (a *API) requireQuestionAccess(w http.ResponseWriter, r *http.Request, user auth.User, questionID int64) bool {
	allowed, err := a.courses.CanAccessQuestion(r.Context(), questionID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check question access", err)
		return false
	}
	if !allowed {
		questionNotFound(w)
		return false
	}
	return true
}

// requireQuestionManager answers 404 unless the caller may change the question.
func (a *API) requireQuestionManager(w http.ResponseWriter, r *http.Request, user auth.User, questionID int64) bool {
	allowed, err := a.courses.CanManageQuestion(r.Context(), questionID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check question management access", err)
		return false
	}
	if !allowed {
		questionNotFound(w)
		return false
	}
	return true
}

// questionRequest is the body of creating and updating a question. Languages and code rules are optional:
// a create without them takes the defaults, an update without them keeps the current ones.
type questionRequest struct {
	Title         string
	Description   string
	Languages     []string
	CodeRules     *courses.CodeRules
	ResourceLimit *resourceLimitRequest
}

// decodeQuestionRequest reads and checks a question body. The resource limit is required only when
// withLimit is set (a create); an update changes limits through the resource-limit endpoint.
func decodeQuestionRequest(w http.ResponseWriter, r *http.Request, withLimit bool) (questionRequest, bool) {
	var payload struct {
		Title         string                `json:"title"`
		Description   string                `json:"description"`
		Languages     *[]string             `json:"languages"`
		CodeRules     *courses.CodeRules    `json:"code_rules"`
		ResourceLimit *resourceLimitRequest `json:"resource_limit"`
	}
	if !decodeJSON(w, r, &payload) {
		return questionRequest{}, false
	}
	payload.Title = strings.TrimSpace(payload.Title)
	if payload.Title == "" || strings.ContainsRune(payload.Title, '\x00') ||
		strings.ContainsRune(payload.Description, '\x00') || !utf8.ValidString(payload.Title) {
		writeError(w, http.StatusBadRequest, "invalid_question", "Judul soal wajib diisi dan tidak boleh mengandung karakter NUL.")
		return questionRequest{}, false
	}
	languages, ok := decodeLanguages(w, payload.Languages)
	if !ok {
		return questionRequest{}, false
	}
	var rules *courses.CodeRules
	if payload.CodeRules != nil {
		normalized, err := courses.NormalizeCodeRules(*payload.CodeRules)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_code_rules", codeRulesMessage)
			return questionRequest{}, false
		}
		rules = &normalized
	}
	if withLimit && (payload.ResourceLimit == nil || !payload.ResourceLimit.valid()) {
		writeError(w, http.StatusBadRequest, "invalid_request", "resource_limit wajib diisi dengan batas sumber daya yang valid.")
		return questionRequest{}, false
	}
	return questionRequest{
		Title: payload.Title, Description: payload.Description,
		Languages: languages, CodeRules: rules, ResourceLimit: payload.ResourceLimit,
	}, true
}

// questionListItem is a question in the list. The test case figures are for the people who manage the
// assignment only: a student gets the question as before, and never learns how many tests are hidden.
type questionListItem struct {
	courses.Question
	*courses.QuestionStats
}

// questionListPage is the list of questions, in the shape of courses.QuestionPage.
type questionListPage struct {
	Items    []questionListItem `json:"items"`
	Page     int                `json:"page"`
	PageSize int                `json:"page_size"`
	HasNext  bool               `json:"has_next"`
}

// listQuestions answers GET /assignments/{id}/questions: every question that is not deleted, in order.
// A manager of the assignment also gets the test case figures of each question.
func (a *API) listQuestions(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentAccess(w, r, user, assignmentID) {
		return
	}
	questions, err := a.courses.ListQuestions(r.Context(), assignmentID)
	if err != nil {
		internalError(w, "list questions", err)
		return
	}
	manager, err := a.courses.CanManageAssignment(r.Context(), assignmentID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check assignment management access", err)
		return
	}
	var stats map[int64]courses.QuestionStats
	if manager {
		if stats, err = a.courses.ListQuestionStats(r.Context(), assignmentID); err != nil {
			internalError(w, "list question stats", err)
			return
		}
	}
	items := make([]questionListItem, 0, len(questions))
	for _, question := range questions {
		item := questionListItem{Question: question}
		if manager {
			figures := stats[question.ID]
			item.QuestionStats = &figures
		}
		items = append(items, item)
	}
	writeJSON(w, http.StatusOK, questionListPage{Items: items, Page: 1, PageSize: len(items)})
}

// createQuestion answers POST /assignments/{id}/questions: a new question after the last one, with its
// resource limit.
func (a *API) createQuestion(w http.ResponseWriter, r *http.Request, user auth.User) {
	assignmentID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}
	if !a.requireAssignmentManager(w, r, user, assignmentID) {
		return
	}
	request, ok := decodeQuestionRequest(w, r, true)
	if !ok {
		return
	}
	languages := []string{language.Default}
	if request.Languages != nil {
		languages = request.Languages
	}
	rules := courses.CodeRules{Constructs: []string{}, Names: []string{}}
	if request.CodeRules != nil {
		rules = *request.CodeRules
	}
	limit := request.ResourceLimit
	question, err := a.courses.CreateQuestion(r.Context(), assignmentID, request.Title, request.Description,
		languages, rules, courses.ResourceLimit{
			CPUTimeMS: limit.CPUTimeMS, MemoryMB: limit.MemoryMB, MaxProcesses: limit.MaxProcesses,
			TimeoutS: limit.TimeoutS, MaxOutputBytes: limit.MaxOutputBytes, TmpfsSizeMB: limit.TmpfsSizeMB,
		}, user.ID)
	if errors.Is(err, courses.ErrCodeRulesNotSupported) {
		writeError(w, http.StatusBadRequest, "invalid_code_rules", codeRulesLanguageMessage)
		return
	}
	if writeGradingTimeError(w, err) {
		return
	}
	if err != nil {
		internalError(w, "create question", err)
		return
	}
	writeJSON(w, http.StatusCreated, question)
}

// getQuestion answers GET /questions/{id}.
func (a *API) getQuestion(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionAccess(w, r, user, questionID) {
		return
	}
	question, err := a.courses.QuestionByID(r.Context(), questionID)
	if errors.Is(err, pgx.ErrNoRows) {
		questionNotFound(w)
		return
	}
	if err != nil {
		internalError(w, "get question", err)
		return
	}
	writeJSON(w, http.StatusOK, question)
}

// updateQuestion answers PUT /questions/{id}. Removing a language only stops new submissions in it.
func (a *API) updateQuestion(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionManager(w, r, user, questionID) {
		return
	}
	request, ok := decodeQuestionRequest(w, r, false)
	if !ok {
		return
	}
	updated, err := a.courses.UpdateQuestion(r.Context(), questionID, request.Title, request.Description,
		request.Languages, request.CodeRules, user.ID)
	if errors.Is(err, courses.ErrCodeRulesNotSupported) {
		writeError(w, http.StatusBadRequest, "invalid_code_rules", codeRulesLanguageMessage)
		return
	}
	if err != nil {
		internalError(w, "update question", err)
		return
	}
	if !updated {
		questionNotFound(w)
		return
	}
	question, err := a.courses.QuestionByID(r.Context(), questionID)
	if err != nil {
		internalError(w, "get updated question", err)
		return
	}
	writeJSON(w, http.StatusOK, question)
}

// deleteQuestion answers DELETE /questions/{id}. A question with submissions is kept, marked deleted. The
// last question of an assignment cannot be deleted (409 last_question).
func (a *API) deleteQuestion(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionManager(w, r, user, questionID) {
		return
	}
	deleted, err := a.courses.DeleteQuestion(r.Context(), questionID, user.ID)
	if errors.Is(err, courses.ErrLastQuestion) {
		writeError(w, http.StatusConflict, "last_question", "Soal terakhir sebuah assignment tidak dapat dihapus. Tambahkan soal lain dulu, atau hapus assignment-nya.")
		return
	}
	if err != nil {
		internalError(w, "delete question", err)
		return
	}
	if !deleted {
		questionNotFound(w)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// getQuestionResourceLimit answers GET /questions/{id}/resource-limit.
func (a *API) getQuestionResourceLimit(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionAccess(w, r, user, questionID) {
		return
	}
	limit, err := a.courses.GetResourceLimit(r.Context(), questionID)
	if err != nil {
		internalError(w, "get resource limit", err)
		return
	}
	writeJSON(w, http.StatusOK, limit)
}

// putQuestionResourceLimit answers PUT /questions/{id}/resource-limit.
func (a *API) putQuestionResourceLimit(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionManager(w, r, user, questionID) {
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
		QuestionID: questionID, CPUTimeMS: request.CPUTimeMS, MemoryMB: request.MemoryMB,
		MaxProcesses: request.MaxProcesses, TimeoutS: request.TimeoutS,
		MaxOutputBytes: request.MaxOutputBytes, TmpfsSizeMB: request.TmpfsSizeMB,
	}, user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		questionNotFound(w)
		return
	}
	if writeGradingTimeError(w, err) {
		return
	}
	if err != nil {
		internalError(w, "update resource limit", err)
		return
	}
	writeJSON(w, http.StatusOK, limit)
}

// listQuestionTestCases answers GET /questions/{id}/testcases. Hidden test cases are listed for managers only.
func (a *API) listQuestionTestCases(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionAccess(w, r, user, questionID) {
		return
	}
	page, pageSize, ok := parsePage(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_pagination", "page dan page_size harus bilangan bulat positif; page_size maksimal 100.")
		return
	}
	includeHidden, err := a.courses.CanManageQuestion(r.Context(), questionID, user.ID, user.Role)
	if err != nil {
		internalError(w, "check hidden test-case access", err)
		return
	}
	result, err := a.courses.ListTestCases(r.Context(), questionID, includeHidden, page, pageSize)
	if err != nil {
		internalError(w, "list test cases", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

// createQuestionTestCase answers POST /questions/{id}/testcases.
func (a *API) createQuestionTestCase(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionManager(w, r, user, questionID) {
		return
	}
	request, ok := decodeTestCaseRequest(w, r)
	if !ok {
		return
	}
	testCase, err := a.courses.CreateTestCase(r.Context(), courses.TestCase{
		QuestionID: questionID, ExternalID: request.ExternalID, Input: request.Input,
		ExpectedOutput: request.ExpectedOutput, Weight: request.Weight,
		IsHidden: request.IsHidden, MatchMode: request.MatchMode,
	}, user.ID)
	if writeGradingTimeError(w, err) {
		return
	}
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "test_case_external_id_exists", "ID eksternal test case sudah digunakan pada soal ini.")
			return
		}
		internalError(w, "create test case", err)
		return
	}
	writeJSON(w, http.StatusCreated, testCase)
}

// nonNil returns an empty list for nil, so an empty list is written as [] and not as null.
func nonNil(list []string) []string {
	if list == nil {
		return []string{}
	}
	return list
}

// exportQuestionTestCases answers GET /questions/{id}/testcases/export with the SRS 7.3 document, schema_version
// 2: the languages and code rules of the question, its resource limit and its test cases. Hidden test
// cases are included, so only the lecturer of the course and an admin may call it.
func (a *API) exportQuestionTestCases(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionManager(w, r, user, questionID) {
		return
	}
	export, err := a.courses.ExportTestCases(r.Context(), questionID)
	if errors.Is(err, pgx.ErrNoRows) {
		questionNotFound(w)
		return
	}
	if err != nil {
		internalError(w, "export test cases", err)
		return
	}

	limit := export.ResourceLimit
	languages := export.Languages
	document := testCaseDocument{
		SchemaVersion: new(int),
		Question:      export.QuestionTitle,
		Languages:     &languages,
		CodeRules: &yamlCodeRules{
			Constructs: nonNil(export.CodeRules.Constructs), Names: nonNil(export.CodeRules.Names),
		},
		ResourceLimit: &yamlResourceLimit{
			CPUTimeMS: limit.CPUTimeMS, MemoryMB: limit.MemoryMB, TmpfsSizeMB: limit.TmpfsSizeMB,
			MaxProcesses: limit.MaxProcesses, TimeoutS: limit.TimeoutS, MaxOutputBytes: limit.MaxOutputBytes,
		},
		TestCases: make([]yamlTestCase, 0, len(export.TestCases)),
	}
	*document.SchemaVersion = testCaseSchemaVersion
	for _, testCase := range export.TestCases {
		document.TestCases = append(document.TestCases, yamlTestCase{
			ExternalID: testCase.ExternalID, Input: testCase.Input, ExpectedOutput: testCase.ExpectedOutput,
			Weight: testCase.Weight, IsHidden: testCase.IsHidden, MatchMode: testCase.MatchMode,
		})
	}
	encoded, err := yaml.Marshal(document)
	if err != nil {
		internalError(w, "encode test case YAML", err)
		return
	}
	w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="testcases-question-%d.yaml"`, questionID))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(encoded)
}

// importQuestionTestCases answers POST /questions/{id}/testcases/import. The body is the SRS 7.3 document,
// schema_version 1 or 2. The languages, code rules, resource limit and every test case are validated
// before anything is written, then applied in one transaction: a file with one bad entry changes nothing.
func (a *API) importQuestionTestCases(w http.ResponseWriter, r *http.Request, user auth.User) {
	questionID, ok := coursePathID(r, "id")
	if !ok {
		questionNotFound(w)
		return
	}
	if !a.requireQuestionManager(w, r, user, questionID) {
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
	parsed, err := parseTestCaseDocument(data)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_yaml", err.Error())
		return
	}

	result, err := a.courses.ImportTestCases(r.Context(), questionID, parsed.Settings, parsed.Limit, parsed.TestCases, user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		questionNotFound(w)
		return
	}
	if errors.Is(err, courses.ErrCodeRulesNotSupported) {
		writeError(w, http.StatusBadRequest, "invalid_code_rules", codeRulesLanguageMessage)
		return
	}
	if writeGradingTimeError(w, err) {
		return
	}
	if err != nil {
		internalError(w, "import test cases", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"created": result.Created, "updated": result.Updated,
		"languages_changed": result.LanguagesChanged, "code_rules_changed": result.CodeRulesChanged,
	})
}

// writeGradingTimeError answers 400 and returns true if err is a *courses.GradingTimeError. The message
// says how many test cases fit, so the lecturer knows what to change.
func writeGradingTimeError(w http.ResponseWriter, err error) bool {
	var tooLong *courses.GradingTimeError
	if !errors.As(err, &tooLong) {
		return false
	}
	message := fmt.Sprintf("Waktu maksimum %d detik terlalu lama: satu submission harus selesai dinilai dalam 15 menit.", tooLong.TimeoutS)
	if fit := courses.MaxTestCases(tooLong.TimeoutS); fit > 0 {
		message = fmt.Sprintf("%d test case dengan waktu maksimum %d detik terlalu lama: satu submission harus selesai "+
			"dinilai dalam 15 menit. Dengan waktu ini paling banyak %d test case.", tooLong.TestCases, tooLong.TimeoutS, fit)
	}
	writeError(w, http.StatusBadRequest, "grading_time_exceeded", message)
	return true
}
