package api

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

// maxEnrollmentRows bounds one import. A class has up to 100 students (SRS 2.5); the limit leaves
// room for a header, blank lines and two classes in one file.
const maxEnrollmentRows = 500

// enrollmentCSV is the parsed import file: the distinct e-mail addresses in file order, and the
// values that are not an address, with their line number, for the lecturer to correct.
type enrollmentCSV struct {
	Emails  []string
	Invalid []invalidEnrollmentRow
}

type invalidEnrollmentRow struct {
	Line  int    `json:"line"`
	Value string `json:"value"`
}

// errNotUTF8 is the message for a file saved in another encoding, such as a Windows code page. Its
// names would be stored wrong, or not at all.
var errNotUTF8 = errors.New("Berkas CSV harus berenkode UTF-8. Di Excel, simpan sebagai \"CSV UTF-8\".")

// parseEnrollmentCSV reads a CSV file with a header row that has an "email" column, in any
// letter case and any position; other columns (a name, a student number) are ignored. The file
// may start with a UTF-8 byte order mark and use a comma or, as spreadsheets in Indonesian locales
// save it, a semicolon. Addresses are lower-cased and listed once. The error text is shown to the
// lecturer.
func parseEnrollmentCSV(data []byte) (enrollmentCSV, error) {
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	if !utf8.Valid(data) {
		return enrollmentCSV{}, errNotUTF8
	}
	reader := newCSVReader(data)

	header, err := reader.Read()
	if errors.Is(err, io.EOF) {
		return enrollmentCSV{}, errors.New("Berkas CSV kosong. Baris pertama harus memuat kolom email.")
	}
	if err != nil {
		return enrollmentCSV{}, fmt.Errorf("Berkas CSV tidak dapat dibaca: %v.", err)
	}
	column := -1
	for i, name := range header {
		if strings.EqualFold(strings.TrimSpace(name), "email") {
			column = i
			break
		}
	}
	if column < 0 {
		return enrollmentCSV{}, errors.New("Baris pertama harus memuat kolom email.")
	}

	parsed := enrollmentCSV{Emails: []string{}, Invalid: []invalidEnrollmentRow{}}
	seen := make(map[string]struct{})
	rows := 0
	for {
		record, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return enrollmentCSV{}, fmt.Errorf("Berkas CSV tidak dapat dibaca: %v.", err)
		}
		line, _ := reader.FieldPos(0)
		var value string
		if column < len(record) {
			value = strings.TrimSpace(record[column])
		}
		if len(record) == 1 && strings.TrimSpace(record[0]) == "" {
			continue // a blank line
		}
		if rows++; rows > maxEnrollmentRows {
			return enrollmentCSV{}, fmt.Errorf("Berkas CSV maksimal %d baris data.", maxEnrollmentRows)
		}
		email := strings.ToLower(value)
		if !validEmail(email) {
			parsed.Invalid = append(parsed.Invalid, invalidEnrollmentRow{Line: line, Value: truncateRunes(value, 100)})
			continue
		}
		if _, dup := seen[email]; !dup {
			seen[email] = struct{}{}
			parsed.Emails = append(parsed.Emails, email)
		}
	}
	return parsed, nil
}

// truncateRunes keeps a long cell from filling the response.
func truncateRunes(value string, limit int) string {
	if runes := []rune(value); len(runes) > limit {
		return string(runes[:limit]) + "…"
	}
	return value
}

// importEnrollments enrolls the students listed in a CSV file into a course (FR-18). Accounts are
// never created here: a student registers first, and the file only says who belongs to the course.
func (a *API) importEnrollments(w http.ResponseWriter, r *http.Request, user auth.User) {
	courseID, ok := coursePathID(r, "id")
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Course tidak ditemukan.")
		return
	}
	if !a.requireCourseManager(w, r, user, courseID) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBytes)
	data, err := io.ReadAll(r.Body)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "Berkas CSV maksimal 1 MiB.")
			return
		}
		writeError(w, http.StatusBadRequest, "invalid_request", "Body tidak dapat dibaca.")
		return
	}
	parsed, err := parseEnrollmentCSV(data)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_csv", err.Error())
		return
	}
	result, err := a.courses.ImportEnrollments(r.Context(), courseID, parsed.Emails, user.ID)
	if err != nil {
		internalError(w, "import course enrollments", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enrolled":         result.Enrolled,
		"already_enrolled": result.AlreadyEnrolled,
		"not_found":        result.NotFound,
		"not_student":      result.NotStudent,
		"invalid":          parsed.Invalid,
	})
}
