package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/language"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/queue"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/ratelimit"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/submissions"
)

func (a *API) createSubmission(w http.ResponseWriter, r *http.Request, user auth.User) {
	if user.Role != auth.RoleStudent {
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return
	}

	limitedBody := http.MaxBytesReader(w, r.Body, maxRequestBytes)
	body, err := io.ReadAll(limitedBody)
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "file_too_large", "Ukuran upload melebihi batas 256 KiB.")
			return
		}
		writeError(w, http.StatusBadRequest, "invalid_request", "Body upload tidak dapat dibaca.")
		return
	}
	r.Body = struct {
		io.Reader
		io.Closer
	}{Reader: bytes.NewReader(body), Closer: limitedBody}
	if err := r.ParseMultipartForm(maxSubmissionBytes); err != nil {
		if invalidMultipartFilename(body) {
			writeError(w, http.StatusBadRequest, "invalid_file", "Nama berkas harus berupa UTF-8 yang valid tanpa karakter NUL.")
			return
		}
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "file_too_large", "Ukuran upload melebihi batas 256 KiB.")
			return
		}

		writeError(w, http.StatusBadRequest, "invalid_request", "Body harus berupa multipart/form-data dengan field question_id dan file.")
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	if r.MultipartForm == nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Body harus berupa multipart/form-data.")
		return
	}
	questionID, ok := a.submissionQuestion(w, r, user)
	if !ok {
		return
	}
	fileHeaders := r.MultipartForm.File["file"]
	if len(fileHeaders) != 1 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Tepat satu berkas harus dikirim pada field file.")
		return
	}
	fileHeader := fileHeaders[0]
	filename := filepath.Base(strings.ReplaceAll(fileHeader.Filename, "\\", "/"))
	languages, err := a.submissions.Languages(r.Context(), user.ID, questionID)
	if errors.Is(err, submissions.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "Soal tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "read question languages", err)
		return
	}
	lang, ok := chooseLanguage(w, r, languages)
	if !ok {
		return
	}
	ext, _ := language.Extension(lang)
	if filename == "." || filename == "" || strings.ContainsRune(filename, '\x00') ||
		!utf8.ValidString(filename) || !language.Matches(lang, filename) {
		writeError(w, http.StatusBadRequest, "invalid_file", "Berkas submission harus memiliki ekstensi "+ext+" untuk assignment ini.")
		return
	}

	file, err := fileHeader.Open()
	if err != nil {
		internalError(w, "open uploaded submission", err)
		return
	}
	data, readErr := io.ReadAll(io.LimitReader(file, maxSubmissionBytes+1))
	closeErr := file.Close()
	if readErr != nil {
		internalError(w, "read uploaded submission", readErr)
		return
	}
	if closeErr != nil {
		internalError(w, "close uploaded submission", closeErr)
		return
	}
	if len(data) > maxSubmissionBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "file_too_large", "Ukuran upload melebihi batas 256 KiB.")
		return
	}

	uploaded, err := os.CreateTemp(a.codeDir, "submission-*"+ext)
	if err != nil {
		internalError(w, "create submission file", err)
		return
	}
	codePath := filepath.Base(uploaded.Name())
	if _, err := uploaded.Write(data); err != nil {
		if closeErr := uploaded.Close(); closeErr != nil {
			err = errors.Join(err, closeErr)
		}
		if removeErr := os.Remove(uploaded.Name()); removeErr != nil {
			err = errors.Join(err, fmt.Errorf("remove incomplete submission: %w", removeErr))
		}
		internalError(w, "write submission file", err)
		return
	}
	if err := uploaded.Sync(); err != nil {
		if closeErr := uploaded.Close(); closeErr != nil {
			err = errors.Join(err, closeErr)
		}
		if removeErr := os.Remove(uploaded.Name()); removeErr != nil {
			err = errors.Join(err, fmt.Errorf("remove incomplete submission: %w", removeErr))
		}
		internalError(w, "sync submission file", err)
		return
	}
	if err := uploaded.Close(); err != nil {
		if removeErr := os.Remove(uploaded.Name()); removeErr != nil {
			err = errors.Join(err, fmt.Errorf("remove incomplete submission: %w", removeErr))
		}
		internalError(w, "close submission file", err)
		return
	}

	currentSettings, err := a.settings.Get(r.Context())
	if err != nil {
		if removeErr := os.Remove(uploaded.Name()); removeErr != nil {
			err = errors.Join(err, fmt.Errorf("remove rejected submission file: %w", removeErr))
		}
		internalError(w, "load submission rate limits", err)
		return
	}
	limits := ratelimit.Limits{
		MaxActive:        currentSettings.MaxActiveSubmissions,
		MinInterval:      time.Duration(currentSettings.MinSubmissionIntervalS) * time.Second,
		MaxPerAssignment: currentSettings.MaxSubmissionsPerAssignment,
	}
	submission, err := a.submissions.Create(
		r.Context(), user.ID, questionID, lang, filename, codePath, len(data), limits,
	)
	if err != nil {
		if removeErr := os.Remove(uploaded.Name()); removeErr != nil {
			internalError(w, "remove rejected submission file", errors.Join(err, removeErr))
			return
		}
		if errors.Is(err, submissions.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "Soal tidak ditemukan.")
			return
		}
		if errors.Is(err, submissions.ErrLanguageMismatch) || errors.Is(err, submissions.ErrLanguageNotAllowed) {
			writeError(w, http.StatusConflict, "language_changed", "Bahasa soal berubah saat berkas diunggah; pilih bahasa dan berkas lagi.")
			return
		}
		if errors.Is(err, submissions.ErrDeadlinePassed) {
			writeError(w, http.StatusConflict, "deadline_passed", "Batas akhir pengumpulan sudah lewat.")
			return
		}
		var limitErr *ratelimit.Error
		if errors.As(err, &limitErr) {
			// Only the interval rule has a known wait; the others clear when a submission finishes
			// or never (the quota), so they carry no Retry-After.
			if limitErr.Rule == ratelimit.RuleInterval {
				w.Header().Set("Retry-After", strconv.FormatInt(retryAfterSeconds(limitErr.RetryAfter), 10))
			}
			writeError(w, http.StatusTooManyRequests, "rate_limit_exceeded", submissionRateLimitMessage(limitErr))
			return
		}
		internalError(w, "create submission", err)
		return
	}

	enqueueCtx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
	defer cancel()
	if err := a.queue.Enqueue(enqueueCtx, queue.Job{SubmissionID: submission.ID, UserID: user.ID}); err != nil &&
		!errors.Is(err, queue.ErrDuplicate) {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
		deleted, cleanupErr := a.submissions.DeleteQueued(cleanupCtx, submission.ID)
		cleanupCancel()
		if deleted {
			if removeErr := os.Remove(uploaded.Name()); removeErr != nil {
				cleanupErr = errors.Join(cleanupErr, fmt.Errorf("remove unqueued submission file: %w", removeErr))
			}
		}
		internalError(w, "enqueue submission", errors.Join(err, cleanupErr))
		return
	}
	writeJSON(w, http.StatusAccepted, submission)
}

// submissionQuestion reads the question an upload is for from the multipart form. A client names the
// question with question_id; one that names only assignment_id is taken to mean the assignment's only
// question, and is refused with question_required when the assignment has several. It writes the
// response and returns false when the request is refused.
func (a *API) submissionQuestion(w http.ResponseWriter, r *http.Request, user auth.User) (int64, bool) {
	questionValues := r.MultipartForm.Value["question_id"]
	assignmentValues := r.MultipartForm.Value["assignment_id"]
	if len(questionValues) > 1 || len(assignmentValues) > 1 {
		writeError(w, http.StatusBadRequest, "invalid_request", "question_id dan assignment_id hanya boleh diisi sekali.")
		return 0, false
	}
	if len(questionValues) == 1 {
		questionID, err := strconv.ParseInt(questionValues[0], 10, 64)
		if err != nil || questionID <= 0 {
			writeError(w, http.StatusBadRequest, "invalid_request", "question_id harus bilangan bulat positif.")
			return 0, false
		}
		return questionID, true
	}
	if len(assignmentValues) != 1 {
		writeError(w, http.StatusBadRequest, "invalid_request", "question_id wajib diisi.")
		return 0, false
	}
	assignmentID, err := strconv.ParseInt(assignmentValues[0], 10, 64)
	if err != nil || assignmentID <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "assignment_id harus bilangan bulat positif.")
		return 0, false
	}
	questionID, err := a.submissions.SingleQuestion(r.Context(), user.ID, assignmentID)
	switch {
	case errors.Is(err, submissions.ErrQuestionRequired):
		writeError(w, http.StatusBadRequest, "question_required", "Assignment ini punya lebih dari satu soal; kirim question_id soal yang dikumpulkan.")
		return 0, false
	case errors.Is(err, submissions.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "Assignment tidak ditemukan.")
		return 0, false
	case err != nil:
		internalError(w, "find the question of an assignment", err)
		return 0, false
	}
	return questionID, true
}

func invalidMultipartFilename(body []byte) bool {
	lines := bytes.Split(body, []byte("\r\n"))
	if len(lines) < 2 || !bytes.HasPrefix(lines[0], []byte("--")) {
		return false
	}
	boundary := lines[0]
	for i := 1; i < len(lines); i++ {
		if !bytes.Equal(lines[i], boundary) {
			continue
		}
		for i++; i < len(lines) && len(lines[i]) > 0; i++ {
			line := lines[i]
			if !bytes.HasPrefix(bytes.ToLower(line), []byte("content-disposition:")) {
				continue
			}
			if !utf8.Valid(line) {
				return true
			}
			if bytes.Contains(line, []byte("filename=")) && bytes.ContainsRune(line, '\x00') {
				return true
			}
		}
	}
	return false
}

func (a *API) listSubmissions(w http.ResponseWriter, r *http.Request, user auth.User) {
	page, pageSize, ok := parsePage(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_pagination", "page dan page_size harus bilangan bulat positif; page_size maksimal 100.")
		return
	}
	var assignmentID int64
	if values, exists := r.URL.Query()["assignment_id"]; exists {
		if len(values) != 1 {
			writeError(w, http.StatusBadRequest, "invalid_assignment_id", "assignment_id harus satu bilangan bulat positif.")
			return
		}
		parsedID, err := strconv.ParseInt(values[0], 10, 64)
		if err != nil || parsedID <= 0 {
			writeError(w, http.StatusBadRequest, "invalid_assignment_id", "assignment_id harus satu bilangan bulat positif.")
			return
		}
		assignmentID = parsedID
	}
	result, err := a.submissions.ListByUser(r.Context(), user.ID, assignmentID, page, pageSize)
	if err != nil {
		internalError(w, "list submissions", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) getSubmission(w http.ResponseWriter, r *http.Request, user auth.User) {
	submissionID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Submission tidak ditemukan.")
		return
	}
	submission, _, err := a.submissions.GetVisible(r.Context(), submissionID, user.ID, user.Role)
	if errors.Is(err, submissions.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "Submission tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "get submission", err)
		return
	}
	writeJSON(w, http.StatusOK, submission)
}

func (a *API) getSubmissionReport(w http.ResponseWriter, r *http.Request, user auth.User) {
	submissionID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Submission tidak ditemukan.")
		return
	}
	submission, canSeeHidden, err := a.submissions.GetVisible(r.Context(), submissionID, user.ID, user.Role)
	if errors.Is(err, submissions.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "Submission tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "check submission report access", err)
		return
	}
	report, err := a.submissions.Report(r.Context(), submission, canSeeHidden)
	if err != nil {
		internalError(w, "get submission report", err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// retryAfterSeconds rounds a wait up to whole seconds, at least one: Retry-After takes whole
// seconds (RFC 9110, 10.2.3), and a client that waits a rounded-down value is refused again.
func retryAfterSeconds(wait time.Duration) int64 {
	seconds := int64(wait / time.Second)
	if wait%time.Second != 0 {
		seconds++
	}
	return max(seconds, 1)
}

func submissionRateLimitMessage(limitErr *ratelimit.Error) string {
	switch limitErr.Rule {
	case ratelimit.RuleActive:
		return "Masih ada submission yang sedang antre atau dinilai untuk soal ini."
	case ratelimit.RuleInterval:
		return fmt.Sprintf("Tunggu setidaknya %d detik sebelum mengirim submission berikutnya.",
			retryAfterSeconds(limitErr.RetryAfter))
	case ratelimit.RuleQuota:
		return fmt.Sprintf("Batas pengumpulan untuk soal ini tercapai (maksimal %d submission).", limitErr.Limit)
	default:
		return "Batas pengumpulan tercapai. Silakan coba lagi nanti."
	}
}

// chooseLanguage returns the language a submission is made in: the one the form names, which must be one
// the question allows, or the question's only language when the form names none. A question with several
// languages needs the form to name one.
func chooseLanguage(w http.ResponseWriter, r *http.Request, languages []string) (string, bool) {
	values := r.MultipartForm.Value["language"]
	if len(values) > 1 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Field language hanya boleh diisi sekali.")
		return "", false
	}
	if len(values) == 1 && values[0] != "" {
		if !language.Contains(languages, values[0]) {
			writeError(w, http.StatusBadRequest, "language_not_allowed", "Bahasa itu tidak dipakai untuk soal ini; pilih salah satu bahasa soal.")
			return "", false
		}
		return values[0], true
	}
	if len(languages) == 1 {
		return languages[0], true
	}
	writeError(w, http.StatusBadRequest, "language_required", "Pilih bahasa pemrograman untuk berkas ini.")
	return "", false
}
