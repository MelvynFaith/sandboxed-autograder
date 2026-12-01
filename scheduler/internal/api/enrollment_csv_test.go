package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

func TestParseEnrollmentCSV(t *testing.T) {
	tests := []struct {
		name        string
		data        string
		wantEmails  []string
		wantInvalid []invalidEnrollmentRow
		wantErr     string
	}{
		{
			name:    "E-mail is not the email column",
			data:    "NIM,Name,E-mail\n1,Ani,ani@example.test\n",
			wantErr: "kolom email",
		},
		{
			name:       "email column in the middle",
			data:       "name,Email,nim\nAni,Ani@Example.Test,1\nBudi,budi@example.test,2\nAni again,ani@example.test,3\n",
			wantEmails: []string{"ani@example.test", "budi@example.test"},
		},
		{
			name:       "byte order mark, CRLF, quotes, blank lines and spaces",
			data:       "\xef\xbb\xbfemail,name\r\n\"ani@example.test\", \"Ani, A.\"\r\n\r\n  budi@example.test  ,Budi\r\n",
			wantEmails: []string{"ani@example.test", "budi@example.test"},
		},
		{
			name:       "semicolon as saved by a spreadsheet in an Indonesian locale",
			data:       "nama;email\nAni;ani@example.test\nBudi;budi@example.test\n",
			wantEmails: []string{"ani@example.test", "budi@example.test"},
		},
		{
			name:        "invalid and empty cells are reported with their line",
			data:        "email\nani@example.test\nnot-an-email\n\n,\n=cmd|' /C calc'!A0\n",
			wantEmails:  []string{"ani@example.test"},
			wantInvalid: []invalidEnrollmentRow{{Line: 3, Value: "not-an-email"}, {Line: 5, Value: ""}, {Line: 6, Value: "=cmd|' /C calc'!A0"}},
		},
		{
			name:        "a short row has no email cell",
			data:        "name,email\nAni\nBudi,budi@example.test\n",
			wantEmails:  []string{"budi@example.test"},
			wantInvalid: []invalidEnrollmentRow{{Line: 2, Value: ""}},
		},
		{name: "header only", data: "email\n", wantEmails: []string{}},
		{name: "empty file", data: "", wantErr: "kosong"},
		{name: "no email column", data: "name,nim\nAni,1\n", wantErr: "kolom email"},
		{name: "unterminated quote", data: "email\n\"ani@example.test\n", wantErr: "tidak dapat dibaca"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			parsed, err := parseEnrollmentCSV([]byte(test.data))
			if test.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), test.wantErr) {
					t.Fatalf("error = %v; want one containing %q", err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("parse: %v", err)
			}
			if !reflect.DeepEqual(parsed.Emails, test.wantEmails) {
				t.Errorf("emails = %q; want %q", parsed.Emails, test.wantEmails)
			}
			wantInvalid := test.wantInvalid
			if wantInvalid == nil {
				wantInvalid = []invalidEnrollmentRow{}
			}
			if !reflect.DeepEqual(parsed.Invalid, wantInvalid) {
				t.Errorf("invalid = %+v; want %+v", parsed.Invalid, wantInvalid)
			}
		})
	}
}

func TestParseEnrollmentCSVLimits(t *testing.T) {
	var rows strings.Builder
	rows.WriteString("email\n")
	for i := 0; i < maxEnrollmentRows; i++ {
		fmt.Fprintf(&rows, "s%d@example.test\n", i)
	}
	if parsed, err := parseEnrollmentCSV([]byte(rows.String())); err != nil || len(parsed.Emails) != maxEnrollmentRows {
		t.Fatalf("a file with %d rows = %d addresses, %v; want all of them", maxEnrollmentRows, len(parsed.Emails), err)
	}
	rows.WriteString("one-too-many@example.test\n")
	if _, err := parseEnrollmentCSV([]byte(rows.String())); err == nil || !strings.Contains(err.Error(), "maksimal 500") {
		t.Fatalf("a file with %d rows: error = %v; want the row limit", maxEnrollmentRows+1, err)
	}

	long := strings.Repeat("x", 300)
	parsed, err := parseEnrollmentCSV([]byte("email\n" + long + "\n"))
	if err != nil || len(parsed.Invalid) != 1 || len([]rune(parsed.Invalid[0].Value)) != 101 {
		t.Fatalf("long cell = %+v, %v; want it cut to 100 characters and an ellipsis", parsed.Invalid, err)
	}
}

// importCSV sends a raw CSV body, like the dashboard does, and decodes the JSON answer.
func importCSV(t *testing.T, env *testEnvironment, path, body, token string) (*http.Response, map[string]any) {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, env.server.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "text/csv")
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	response, err := env.server.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{}
	if len(bytes.TrimSpace(raw)) > 0 {
		if err := json.Unmarshal(raw, &payload); err != nil {
			t.Fatalf("decode %q: %v", raw, err)
		}
	}
	return response, payload
}

func TestImportEnrollments(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	importPath := fixture.coursePath + "/enrollments/import"
	ani, _ := createCourseTestUser(t, env, "Ani", "ani@example.test", auth.RoleStudent)
	budi, _ := createCourseTestUser(t, env, "Budi", "budi@example.test", auth.RoleStudent)

	// One file with a new student, one enrolled already (the fixture student), an unknown address, a
	// lecturer, a malformed cell and a repeated address.
	file := "name,email\n" +
		"Ani," + strings.ToUpper(ani.Email) + "\n" +
		"Student," + fixture.student.Email + "\n" +
		"Nobody,nobody@example.test\n" +
		"Lecturer," + fixture.lecturer.Email + "\n" +
		"Broken,broken\n" +
		"Ani again," + ani.Email + "\n"
	response, payload := importCSV(t, env, importPath, file, fixture.lecturerAccess)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("import = %d, %#v", response.StatusCode, payload)
	}
	want := map[string]any{
		"enrolled":         float64(1),
		"already_enrolled": float64(1),
		"not_found":        []any{"nobody@example.test"},
		"not_student":      []any{fixture.lecturer.Email},
		"invalid":          []any{map[string]any{"line": float64(6), "value": "broken"}},
	}
	if !reflect.DeepEqual(payload, want) {
		t.Fatalf("import result = %#v; want %#v", payload, want)
	}

	// The same file again changes nothing: both students are enrolled already.
	response, payload = importCSV(t, env, importPath, file, fixture.lecturerAccess)
	if response.StatusCode != http.StatusOK || payload["enrolled"] != float64(0) || payload["already_enrolled"] != float64(2) {
		t.Fatalf("second import = %d, %#v; want 0 enrolled and 2 already enrolled", response.StatusCode, payload)
	}

	// The enrolled student can see the course, so the enrollment is real; Budi was not in the file.
	response, list := env.request(t, http.MethodGet, fixture.coursePath+"/enrollments?page=1&page_size=100", nil, fixture.lecturerAccess)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("list enrollments = %d, %#v", response.StatusCode, list)
	}
	emails := map[string]bool{}
	for _, raw := range list["items"].([]any) {
		emails[raw.(map[string]any)["email"].(string)] = true
	}
	if !emails[ani.Email] || emails[budi.Email] || len(emails) != 2 {
		t.Fatalf("enrolled = %v; want the fixture student and Ani only", emails)
	}

	// An admin may import into any course.
	response, payload = importCSV(t, env, importPath, "email\n"+budi.Email+"\n", fixture.adminAccess)
	if response.StatusCode != http.StatusOK || payload["enrolled"] != float64(1) {
		t.Fatalf("admin import = %d, %#v", response.StatusCode, payload)
	}
}

func TestImportEnrollmentsAccessAndLimits(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	importPath := fixture.coursePath + "/enrollments/import"
	const file = "email\nstudent@example.test\n"

	for _, test := range []struct {
		name, path, token string
		want              int
	}{
		{"anonymous", importPath, "", http.StatusUnauthorized},
		{"student", importPath, fixture.studentAccess, http.StatusNotFound},
		{"another lecturer", importPath, fixture.otherLecturerAuth, http.StatusNotFound},
		{"unknown course", "/api/v1/courses/999999/enrollments/import", fixture.lecturerAccess, http.StatusNotFound},
		{"malformed course id", "/api/v1/courses/abc/enrollments/import", fixture.lecturerAccess, http.StatusNotFound},
	} {
		t.Run(test.name, func(t *testing.T) {
			response, payload := importCSV(t, env, test.path, file, test.token)
			if response.StatusCode != test.want {
				t.Fatalf("status = %d, %#v; want %d", response.StatusCode, payload, test.want)
			}
		})
	}

	response, payload := importCSV(t, env, importPath, "name,nim\nAni,1\n", fixture.lecturerAccess)
	if response.StatusCode != http.StatusBadRequest {
		t.Fatalf("file without an email column = %d, %#v; want 400", response.StatusCode, payload)
	}
	assertError(t, payload, "invalid_csv")

	response, payload = importCSV(t, env, importPath, "email\n"+strings.Repeat("a", 2<<20), fixture.lecturerAccess)
	if response.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("2 MiB file = %d, %#v; want 413", response.StatusCode, payload)
	}
	assertError(t, payload, "payload_too_large")

	// Header only: valid, and nothing happens.
	response, payload = importCSV(t, env, importPath, "email\n", fixture.lecturerAccess)
	if response.StatusCode != http.StatusOK || payload["enrolled"] != float64(0) {
		t.Fatalf("header-only file = %d, %#v", response.StatusCode, payload)
	}
}
