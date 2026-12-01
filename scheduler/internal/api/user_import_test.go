package api

import (
	"fmt"
	"net/http"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

func TestParseUserImportCSV(t *testing.T) {
	tests := []struct {
		name        string
		data        string
		wantUsers   []importedUser
		wantInvalid []invalidUserRow
		wantErr     string
	}{
		{
			name: "columns in any order, any case, and a role",
			data: "Role,EMAIL,Name,nim\nlecturer,Dosen@Example.Test,Dewi,1\n,ani@example.test,Ani,2\nMahasiswa,budi@example.test,Budi,3\n",
			wantUsers: []importedUser{
				{Name: "Dewi", Email: "dosen@example.test", Role: auth.RoleLecturer},
				{Name: "Ani", Email: "ani@example.test", Role: auth.RoleStudent},
				{Name: "Budi", Email: "budi@example.test", Role: auth.RoleStudent},
			},
		},
		{
			name:      "nama and peran, semicolon, byte order mark",
			data:      "\xef\xbb\xbfnama;email;peran\nAni;ani@example.test;dosen\n",
			wantUsers: []importedUser{{Name: "Ani", Email: "ani@example.test", Role: auth.RoleLecturer}},
		},
		{
			name:      "quotes, CRLF, blank lines and spaces",
			data:      "name,email\r\n\"Ani, A.\", ani@example.test \r\n\r\n",
			wantUsers: []importedUser{{Name: "Ani, A.", Email: "ani@example.test", Role: auth.RoleStudent}},
		},
		{
			name: "problems are reported with their line and the other rows survive",
			data: "name,email,role\n" +
				"Ani,ani@example.test,\n" + // line 2: fine
				",nameless@example.test,\n" + // line 3: no name
				"Budi,not-an-email,\n" + // line 4: bad email
				"Cici,cici@example.test,admin\n" + // line 5: an admin cannot be imported
				"Ani again,ANI@example.test,\n" + // line 6: repeated address
				"Dedi,dedi@example.test,teacher\n", // line 7: unknown role
			wantUsers: []importedUser{{Name: "Ani", Email: "ani@example.test", Role: auth.RoleStudent}},
			wantInvalid: []invalidUserRow{
				{Line: 3, Message: "Nama wajib diisi dan maksimal 200 karakter."},
				{Line: 4, Message: "Email tidak valid."},
				{Line: 5, Message: "Peran harus kosong (mahasiswa), student, mahasiswa, lecturer, atau dosen."},
				{Line: 6, Message: "Email muncul lebih dari sekali di berkas ini."},
				{Line: 7, Message: "Peran harus kosong (mahasiswa), student, mahasiswa, lecturer, atau dosen."},
			},
		},
		{
			name:      "a short row is missing cells, not a crash",
			data:      "name,email\nAni\nBudi,budi@example.test\n",
			wantUsers: []importedUser{{Name: "Budi", Email: "budi@example.test", Role: auth.RoleStudent}},
			wantInvalid: []invalidUserRow{
				{Line: 2, Message: "Email tidak valid."},
			},
		},
		{
			name:        "a name over 200 characters",
			data:        "name,email\n" + strings.Repeat("n", 201) + ",ani@example.test\n",
			wantInvalid: []invalidUserRow{{Line: 2, Message: "Nama wajib diisi dan maksimal 200 karakter."}},
		},
		{name: "header only", data: "name,email\n"},
		{name: "empty file", data: "", wantErr: "kosong"},
		{name: "no name column", data: "email\nani@example.test\n", wantErr: "kolom name dan email"},
		{name: "no email column", data: "name\nAni\n", wantErr: "kolom name dan email"},
		{name: "unterminated quote", data: "name,email\n\"Ani,ani@example.test\n", wantErr: "tidak dapat dibaca"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			parsed, err := parseUserImportCSV([]byte(test.data))
			if test.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), test.wantErr) {
					t.Fatalf("error = %v; want one containing %q", err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("parse: %v", err)
			}
			wantUsers, wantInvalid := test.wantUsers, test.wantInvalid
			if wantUsers == nil {
				wantUsers = []importedUser{}
			}
			if wantInvalid == nil {
				wantInvalid = []invalidUserRow{}
			}
			if !reflect.DeepEqual(parsed.Users, wantUsers) {
				t.Errorf("users = %+v; want %+v", parsed.Users, wantUsers)
			}
			if !reflect.DeepEqual(parsed.Invalid, wantInvalid) {
				t.Errorf("invalid = %+v; want %+v", parsed.Invalid, wantInvalid)
			}
		})
	}
}

func TestParseUserImportCSVLimit(t *testing.T) {
	var rows strings.Builder
	rows.WriteString("name,email\n")
	for i := 0; i < maxUserImportRows; i++ {
		fmt.Fprintf(&rows, "S%d,s%d@example.test\n", i, i)
	}
	if parsed, err := parseUserImportCSV([]byte(rows.String())); err != nil || len(parsed.Users) != maxUserImportRows {
		t.Fatalf("a file with %d rows = %d users, %v; want all of them", maxUserImportRows, len(parsed.Users), err)
	}
	rows.WriteString("One,one-too-many@example.test\n")
	if _, err := parseUserImportCSV([]byte(rows.String())); err == nil || !strings.Contains(err.Error(), "maksimal 200") {
		t.Fatalf("a file with %d rows: error = %v; want the row limit", maxUserImportRows+1, err)
	}
}

func TestImportUsers(t *testing.T) {
	env := newTestEnvironment(t)
	_, adminAccess := createCourseTestUser(t, env, "Admin", "admin@example.test", auth.RoleAdmin)
	_, lecturerAccess := createCourseTestUser(t, env, "Lecturer", "lecturer@example.test", auth.RoleLecturer)
	taken, _ := createCourseTestUser(t, env, "Already", "already@example.test", auth.RoleStudent)
	const path = "/api/v1/admin/users/import"

	file := "name,email,role\n" +
		"Ani,ani@example.test,\n" +
		"Dewi,dewi@example.test,dosen\n" +
		"Already," + taken.Email + ",\n" +
		"Broken,broken,\n"
	response, payload := importCSV(t, env, path, file, adminAccess)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("import = %d, %#v", response.StatusCode, payload)
	}
	if got := response.Header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q; the passwords must not be cached", got)
	}
	if !reflect.DeepEqual(payload["already_exists"], []any{taken.Email}) {
		t.Errorf("already_exists = %#v", payload["already_exists"])
	}
	invalid, _ := payload["invalid"].([]any)
	if len(invalid) != 1 || invalid[0].(map[string]any)["line"] != float64(5) {
		t.Errorf("invalid = %#v; want the broken row on line 5", payload["invalid"])
	}
	created, _ := payload["created"].([]any)
	if len(created) != 2 {
		t.Fatalf("created = %#v; want Ani and Dewi", payload["created"])
	}
	passwords := map[string]string{}
	shape := regexp.MustCompile(`^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$`)
	for _, raw := range created {
		entry := raw.(map[string]any)
		password := entry["password"].(string)
		if !shape.MatchString(password) {
			t.Errorf("password %q does not have the one-time shape", password)
		}
		passwords[entry["email"].(string)] = password
	}
	if created[1].(map[string]any)["role"] != auth.RoleLecturer || created[0].(map[string]any)["role"] != auth.RoleStudent {
		t.Errorf("roles = %#v; want STUDENT then LECTURER", created)
	}
	if passwords["ani@example.test"] == passwords["dewi@example.test"] {
		t.Error("two accounts got the same one-time password")
	}

	// The audit row names the admin and counts, and never holds a password.
	var event, detail string
	if err := env.pool.QueryRow(t.Context(), `SELECT event_type, detail FROM audit_logs WHERE event_type = $1`, auth.EventUsersImported).Scan(&event, &detail); err != nil {
		t.Fatalf("audit row: %v", err)
	}
	if !strings.Contains(detail, `"created":2`) || !strings.Contains(detail, `"skipped":2`) {
		t.Errorf("audit detail = %s; want 2 created and 2 skipped", detail)
	}
	for _, password := range passwords {
		if strings.Contains(detail, password) {
			t.Errorf("the audit detail holds a password: %s", detail)
		}
	}
	var hash string
	if err := env.pool.QueryRow(t.Context(), `SELECT password_hash FROM users WHERE email = 'ani@example.test'`).Scan(&hash); err != nil || strings.Contains(hash, passwords["ani@example.test"]) || !strings.HasPrefix(hash, "$argon2id$") {
		t.Fatalf("the password must be stored as an Argon2id hash only: %q, %v", hash, err)
	}

	// The one-time password logs in, and the account is flagged.
	login := env.login(t, "ani@example.test", passwords["ani@example.test"])
	user := login["user"].(map[string]any)
	if user["must_change_password"] != true || user["role"] != auth.RoleStudent {
		t.Fatalf("login user = %#v; want a student that must change the password", user)
	}
	access := login["access_token"].(string)

	// Until the password changes, the API refuses everything but the profile and the change.
	if r, p := env.request(t, http.MethodGet, "/api/v1/users/me", nil, access); r.StatusCode != http.StatusOK || p["must_change_password"] != true {
		t.Fatalf("GET /users/me = %d, %#v; want the profile with the flag", r.StatusCode, p)
	}
	for _, blocked := range []struct{ method, path string }{
		{http.MethodGet, "/api/v1/assignments"},
		{http.MethodGet, "/api/v1/courses"},
		{http.MethodGet, "/api/v1/submissions"},
		{http.MethodPut, "/api/v1/users/me"},
		{http.MethodPost, "/api/v1/ws-tickets"},
	} {
		r, p := env.request(t, blocked.method, blocked.path, nil, access)
		if r.StatusCode != http.StatusForbidden {
			t.Errorf("%s %s = %d, %#v; want 403 while the password is one-time", blocked.method, blocked.path, r.StatusCode, p)
			continue
		}
		assertError(t, p, "password_change_required")
	}

	// The new password must differ from the one-time one, and the wrong old one is refused.
	change := func(current, next string) (*http.Response, map[string]any) {
		return env.request(t, http.MethodPut, "/api/v1/users/me/password",
			map[string]string{"current_password": current, "new_password": next}, access)
	}
	if r, p := change(passwords["ani@example.test"], "short"); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("a 5-character password = %d, %#v; want 400", r.StatusCode, p)
	}
	if r, p := change(passwords["ani@example.test"], passwords["ani@example.test"]); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("the same password = %d, %#v; want 400", r.StatusCode, p)
	}
	if r, p := change("WRONG-WRONG-WRON", "a new password 1"); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("a wrong old password = %d, %#v; want 400", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodGet, "/api/v1/courses", nil, access); r.StatusCode != http.StatusForbidden {
		t.Fatalf("a refused change must not lift the block: %d, %#v", r.StatusCode, p)
	}
	if r, p := change(passwords["ani@example.test"], "a new password 1"); r.StatusCode != http.StatusNoContent {
		t.Fatalf("change password = %d, %#v; want 204", r.StatusCode, p)
	}
	if r, p := env.request(t, http.MethodGet, "/api/v1/courses", nil, access); r.StatusCode != http.StatusOK {
		t.Fatalf("after the change = %d, %#v; want the API open again", r.StatusCode, p)
	}
	relogin := env.login(t, "ani@example.test", "a new password 1")
	if relogin["user"].(map[string]any)["must_change_password"] != false {
		t.Fatalf("login after the change = %#v; want the flag cleared", relogin["user"])
	}
	if r, _ := env.request(t, http.MethodPost, "/api/v1/auth/login", map[string]string{"email": "ani@example.test", "password": passwords["ani@example.test"]}, ""); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("the one-time password still logs in: %d", r.StatusCode)
	}

	// Sending the file again creates nobody and writes no second audit row.
	response, payload = importCSV(t, env, path, file, adminAccess)
	if response.StatusCode != http.StatusOK || len(payload["created"].([]any)) != 0 || len(payload["already_exists"].([]any)) != 3 {
		t.Fatalf("second import = %d, %#v; want nobody created and three existing", response.StatusCode, payload)
	}
	var rows int
	if err := env.pool.QueryRow(t.Context(), `SELECT count(*) FROM audit_logs WHERE event_type = $1`, auth.EventUsersImported).Scan(&rows); err != nil || rows != 1 {
		t.Fatalf("audit rows = %d, %v; want 1", rows, err)
	}

	// Only an admin may import; anyone else is refused before the file is read.
	for name, token := range map[string]string{"lecturer": lecturerAccess, "anonymous": ""} {
		r, p := importCSV(t, env, path, file, token)
		if r.StatusCode != http.StatusForbidden && r.StatusCode != http.StatusUnauthorized {
			t.Errorf("%s import = %d, %#v; want 401 or 403", name, r.StatusCode, p)
		}
	}
	if r, p := importCSV(t, env, path, "name\nAni\n", adminAccess); r.StatusCode != http.StatusBadRequest {
		t.Errorf("a file without the email column = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "invalid_csv")
	}
}

func TestSelfRegisteredAccountsAreNotBlocked(t *testing.T) {
	env := newTestEnvironment(t)
	env.register(t, "Ani", "ani@example.test", "a password 12")
	login := env.login(t, "ani@example.test", "a password 12")
	if login["user"].(map[string]any)["must_change_password"] != false {
		t.Fatalf("a self-registered account = %#v; want no flag", login["user"])
	}
	if r, p := env.request(t, http.MethodGet, "/api/v1/courses", nil, login["access_token"].(string)); r.StatusCode != http.StatusOK {
		t.Fatalf("GET /courses = %d, %#v", r.StatusCode, p)
	}
}
