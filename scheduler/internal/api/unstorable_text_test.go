package api

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

// PostgreSQL text cannot hold a NUL character or bytes that are not UTF-8. A client that sends one made
// a bad request; it is not a failure of the server.
func TestTextPostgreSQLCannotStoreIsABadRequest(t *testing.T) {
	env := newTestEnvironment(t)
	_ = env.register(t, "Admin", "admin@example.test", "admin-passphrase")
	if _, err := env.pool.Exec(t.Context(), `UPDATE users SET role = $1`, auth.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	access := stringField(t, env.login(t, "admin@example.test", "admin-passphrase"), "access_token")

	for _, tc := range []struct {
		name, method, path string
		body               any
	}{
		{"login", http.MethodPost, "/api/v1/auth/login", map[string]string{"email": "a\x00@example.test", "password": "x"}},
		{"register", http.MethodPost, "/api/v1/auth/register",
			map[string]string{"name": "A\x00", "email": "new@example.test", "password": "long-enough-passphrase"}},
		{"profile", http.MethodPut, "/api/v1/users/me", map[string]string{"name": "A\x00"}},
		{"search", http.MethodGet, "/api/v1/admin/users?q=%00", nil},
		{"search that is not UTF-8", http.MethodGet, "/api/v1/admin/users?q=%ff", nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			response, payload := env.request(t, tc.method, tc.path, tc.body, access)
			if response.StatusCode != http.StatusBadRequest {
				t.Fatalf("status = %d, %#v; want 400", response.StatusCode, payload)
			}
			assertError(t, payload, "invalid_request")
		})
	}
}

// A spreadsheet that saves CSV in a Windows code page writes "José" with a byte that is not UTF-8.
func TestCSVImportNamesTheEncodingProblem(t *testing.T) {
	const file = "name,email\nJos\xe9,jose@example.test\n"
	if _, err := parseUserImportCSV([]byte(file)); err == nil || !strings.Contains(err.Error(), "UTF-8") {
		t.Errorf("account import error = %v; want one that names UTF-8", err)
	}
	if _, err := parseEnrollmentCSV([]byte(file)); err == nil || !strings.Contains(err.Error(), "UTF-8") {
		t.Errorf("enrollment import error = %v; want one that names UTF-8", err)
	}

	env := newTestEnvironment(t)
	_ = env.register(t, "Admin", "admin@example.test", "admin-passphrase")
	if _, err := env.pool.Exec(t.Context(), `UPDATE users SET role = $1`, auth.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	access := stringField(t, env.login(t, "admin@example.test", "admin-passphrase"), "access_token")
	request, err := http.NewRequestWithContext(t.Context(), http.MethodPost,
		env.server.URL+"/api/v1/admin/users/import", strings.NewReader(file))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+access)
	response, err := env.server.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "invalid_csv") {
		t.Fatalf("import = %d, %s; want 400 invalid_csv", response.StatusCode, body)
	}
}
