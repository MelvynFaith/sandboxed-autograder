package api

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

// maxUserImportRows bounds one account import. Every account costs one Argon2id hash (about 64 MiB and
// tens of milliseconds), computed one after the other so that logins keep most of the hashing slots;
// 200 rows stay far below the proxy's 60 second read timeout and cover two classes of 100 (SRS 2.5).
const maxUserImportRows = 200

// importedUser is a valid row of the account file.
type importedUser struct {
	Name  string
	Email string
	Role  string
}

// invalidUserRow names a row that was not imported and says why, for the administrator to correct.
type invalidUserRow struct {
	Line    int    `json:"line"`
	Message string `json:"message"`
}

// userImportCSV is the parsed account file: the valid rows in file order, and the rows that are not.
type userImportCSV struct {
	Users   []importedUser
	Invalid []invalidUserRow
}

// headerColumn returns the index of the first header cell that equals one of names, ignoring letter
// case and surrounding spaces, or -1.
func headerColumn(header []string, names ...string) int {
	for i, cell := range header {
		for _, name := range names {
			if strings.EqualFold(strings.TrimSpace(cell), name) {
				return i
			}
		}
	}
	return -1
}

// importRole reads the optional role cell. An empty cell is a student. An administrator account is
// never created from a file: the first one comes from the seed command and later ones from a role
// change, both of which leave a trace an import does not.
func importRole(cell string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(cell)) {
	case "", "student", "mahasiswa":
		return auth.RoleStudent, true
	case "lecturer", "dosen":
		return auth.RoleLecturer, true
	}
	return "", false
}

// parseUserImportCSV reads a CSV file with a header row that has the columns email and name (or nama),
// and optionally role (or peran), in any letter case and position; other columns are ignored. It
// accepts what parseEnrollmentCSV accepts: a UTF-8 byte order mark, and a comma or a semicolon. An
// address is lower-cased; one that appears twice is imported once and the repeat is reported. The
// error text is shown to the administrator.
func parseUserImportCSV(data []byte) (userImportCSV, error) {
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	if !utf8.Valid(data) {
		return userImportCSV{}, errNotUTF8
	}
	reader := newCSVReader(data)

	header, err := reader.Read()
	if errors.Is(err, io.EOF) {
		return userImportCSV{}, errors.New("Berkas CSV kosong. Baris pertama harus memuat kolom name dan email.")
	}
	if err != nil {
		return userImportCSV{}, fmt.Errorf("Berkas CSV tidak dapat dibaca: %v.", err)
	}
	emailColumn := headerColumn(header, "email")
	nameColumn := headerColumn(header, "name", "nama")
	roleColumn := headerColumn(header, "role", "peran")
	if emailColumn < 0 || nameColumn < 0 {
		return userImportCSV{}, errors.New("Baris pertama harus memuat kolom name dan email.")
	}

	cell := func(record []string, column int) string {
		if column < 0 || column >= len(record) {
			return ""
		}
		return strings.TrimSpace(record[column])
	}
	parsed := userImportCSV{Users: []importedUser{}, Invalid: []invalidUserRow{}}
	seen := make(map[string]struct{})
	rows := 0
	for {
		record, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return userImportCSV{}, fmt.Errorf("Berkas CSV tidak dapat dibaca: %v.", err)
		}
		line, _ := reader.FieldPos(0)
		if len(record) == 1 && strings.TrimSpace(record[0]) == "" {
			continue // a blank line
		}
		if rows++; rows > maxUserImportRows {
			return userImportCSV{}, fmt.Errorf("Berkas CSV maksimal %d baris data.", maxUserImportRows)
		}
		name := cell(record, nameColumn)
		email := strings.ToLower(cell(record, emailColumn))
		role, roleOK := importRole(cell(record, roleColumn))
		problem := ""
		switch {
		case name == "" || utf8.RuneCountInString(name) > maxUserNameLength:
			problem = fmt.Sprintf("Nama wajib diisi dan maksimal %d karakter.", maxUserNameLength)
		case !validEmail(email):
			problem = "Email tidak valid."
		case !roleOK:
			problem = "Peran harus kosong (mahasiswa), student, mahasiswa, lecturer, atau dosen."
		}
		if problem == "" {
			if _, dup := seen[email]; dup {
				problem = "Email muncul lebih dari sekali di berkas ini."
			}
		}
		if problem != "" {
			parsed.Invalid = append(parsed.Invalid, invalidUserRow{Line: line, Message: problem})
			continue
		}
		seen[email] = struct{}{}
		parsed.Users = append(parsed.Users, importedUser{Name: name, Email: email, Role: role})
	}
	return parsed, nil
}

// newCSVReader reads data as the account and enrollment files are written: a comma separates the
// cells, or a semicolon when the first line has more of them, as spreadsheets in Indonesian locales
// save it.
func newCSVReader(data []byte) *csv.Reader {
	reader := csv.NewReader(bytes.NewReader(data))
	reader.FieldsPerRecord = -1
	reader.TrimLeadingSpace = true
	reader.Comma = ','
	if firstLine, _, _ := bytes.Cut(data, []byte("\n")); bytes.Count(firstLine, []byte(";")) > bytes.Count(firstLine, []byte(",")) {
		reader.Comma = ';'
	}
	return reader
}

// createdUser is one account of the answer. Password is the one-time password in clear text: this
// answer is the only place it ever exists, because the database keeps its hash only.
type createdUser struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Role     string `json:"role"`
	Password string `json:"password"`
}

// importUsers creates the accounts of a CSV file (admin only). Each account gets a random one-time
// password and must_change_password, so its owner has to choose their own password at the first login
// and the API refuses everything else until then. An address that already has an account is left
// alone and listed. The answer is the only copy of the passwords: it is never cached, and the audit
// row records counts only.
func (a *API) importUsers(w http.ResponseWriter, r *http.Request, admin auth.User) {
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
	parsed, err := parseUserImportCSV(data)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_csv", err.Error())
		return
	}

	emails := make([]string, len(parsed.Users))
	for i, user := range parsed.Users {
		emails[i] = user.Email
	}
	existing, err := a.store.ExistingEmails(r.Context(), emails)
	if err != nil {
		internalError(w, "find existing emails for the user import", err)
		return
	}

	passwords := make(map[string]string, len(parsed.Users))
	newUsers := make([]auth.NewUser, 0, len(parsed.Users))
	alreadyExists := []string{}
	for _, user := range parsed.Users {
		if _, taken := existing[user.Email]; taken {
			alreadyExists = append(alreadyExists, user.Email)
			continue
		}
		password, err := auth.NewOneTimePassword()
		if err != nil {
			internalError(w, "generate a one-time password", err)
			return
		}
		hash, err := auth.HashPasswordContext(r.Context(), password)
		if err != nil {
			internalError(w, "hash a one-time password", err)
			return
		}
		passwords[user.Email] = password
		newUsers = append(newUsers, auth.NewUser{Name: user.Name, Email: user.Email, PasswordHash: hash, Role: user.Role})
	}

	created, err := a.store.ImportUsers(r.Context(), admin.ID, newUsers, len(parsed.Invalid)+len(alreadyExists))
	if err != nil {
		internalError(w, "import users", err)
		return
	}
	answer := make([]createdUser, 0, len(created))
	for _, user := range newUsers {
		if _, ok := created[user.Email]; ok {
			answer = append(answer, createdUser{Name: user.Name, Email: user.Email, Role: user.Role, Password: passwords[user.Email]})
		} else {
			alreadyExists = append(alreadyExists, user.Email) // an account appeared while hashing
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"created":        answer,
		"already_exists": alreadyExists,
		"invalid":        parsed.Invalid,
	})
}
