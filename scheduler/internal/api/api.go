package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/health"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/progress"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/queue"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/settings"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/submissions"
	"github.com/jackc/pgx/v5/pgconn"
)

const maxRequestBytes = 1 << 20
const maxSubmissionBytes = 256 << 10
const maxUserNameLength = 200

var (
	dummyPasswordHashMu sync.Mutex
	dummyPasswordHash   string
)

type API struct {
	store       *auth.Store
	courses     *courses.Store
	tokens      *auth.Tokens
	tickets     *auth.TicketStore
	logins      *auth.LoginThrottle
	submissions *submissions.Store
	settings    *settings.Store
	auditLogs   *audit.Store
	checker     *health.Checker // worker count and queue depth, the same numbers as /healthz
	queue       queue.JobQueue
	codeDir     string
	publish     func(progress.Event) // sends a state change to the dashboards that watch it (FR-08)
	mux         *http.ServeMux
}

// NewHandler builds the API. publish receives the progress events the API itself causes; it must not block,
// and progress.Hub.Publish fits. Nil means no events.
func NewHandler(
	store *auth.Store,
	tokens *auth.Tokens,
	tickets *auth.TicketStore,
	courseStore *courses.Store,
	submissionStore *submissions.Store,
	settingsStore *settings.Store,
	auditStore *audit.Store,
	checker *health.Checker,
	jobs queue.JobQueue,
	codeDir string,
	publish func(progress.Event),
) *API {
	if tickets == nil {
		tickets, _ = auth.NewTicketStore(auth.MaxTicketTTL)
	}
	if publish == nil {
		publish = func(progress.Event) {}
	}
	api := &API{
		store: store, courses: courseStore, tokens: tokens, tickets: tickets, logins: auth.NewLoginThrottle(),
		submissions: submissionStore, settings: settingsStore, queue: jobs, codeDir: codeDir,
		auditLogs: auditStore, checker: checker, publish: publish,
		mux: http.NewServeMux(),
	}
	api.routes()
	return api
}

func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	a.mux.ServeHTTP(w, r)
}

func (a *API) routes() {
	a.mux.HandleFunc("POST /api/v1/auth/register", a.register)
	a.mux.HandleFunc("POST /api/v1/auth/login", a.login)
	a.mux.HandleFunc("POST /api/v1/auth/refresh", a.refresh)
	a.mux.HandleFunc("POST /api/v1/auth/logout", a.logout)
	a.mux.HandleFunc("GET /api/v1/users/me", a.requireAuth(a.getMe))
	a.mux.HandleFunc("PUT /api/v1/users/me", a.requireAuth(a.updateMe))
	a.mux.HandleFunc("PUT /api/v1/users/me/password", a.requireAuth(a.changePassword))
	a.mux.HandleFunc("POST /api/v1/ws-tickets", a.requireAuth(a.createWSTicket))
	a.mux.HandleFunc("POST /api/v1/submissions", a.requireAuth(a.createSubmission))
	a.mux.HandleFunc("POST /api/v1/submissions/{id}/regrade", a.requireAuth(a.regradeSubmission))
	a.mux.HandleFunc("GET /api/v1/submissions", a.requireAuth(a.listSubmissions))
	a.mux.HandleFunc("DELETE /api/v1/submissions/{id}", a.requireAuth(a.cancelSubmission))
	a.mux.HandleFunc("GET /api/v1/submissions/{id}", a.requireAuth(a.getSubmission))
	a.mux.HandleFunc("GET /api/v1/submissions/{id}/report", a.requireAuth(a.getSubmissionReport))
	a.mux.HandleFunc("GET /api/v1/submissions/{id}/code", a.requireAuth(a.getSubmissionCode))
	a.mux.HandleFunc("GET /api/v1/courses", a.requireAuth(a.listCourses))
	a.mux.HandleFunc("POST /api/v1/courses", a.requireAuth(a.createCourse))
	a.mux.HandleFunc("GET /api/v1/courses/{id}/enrollments", a.requireAuth(a.listEnrollments))
	a.mux.HandleFunc("POST /api/v1/courses/{id}/enrollments", a.requireAuth(a.createEnrollment))
	a.mux.HandleFunc("POST /api/v1/courses/{id}/enrollments/import", a.requireAuth(a.importEnrollments))
	a.mux.HandleFunc("DELETE /api/v1/courses/{id}/enrollments/{user_id}", a.requireAuth(a.deleteEnrollment))
	a.mux.HandleFunc("GET /api/v1/courses/{id}/assignments", a.requireAuth(a.listCourseAssignments))
	a.mux.HandleFunc("POST /api/v1/courses/{id}/assignments", a.requireAuth(a.createAssignment))
	a.mux.HandleFunc("GET /api/v1/assignments", a.requireAuth(a.listAssignments))
	a.mux.HandleFunc("GET /api/v1/assignments/{id}", a.requireAuth(a.getAssignment))
	a.mux.HandleFunc("PUT /api/v1/assignments/{id}", a.requireAuth(a.updateAssignment))
	a.mux.HandleFunc("DELETE /api/v1/assignments/{id}", a.requireAuth(a.deleteAssignment))
	a.mux.HandleFunc("POST /api/v1/assignments/{id}/regrade", a.requireAuth(a.regradeAssignment))
	a.mux.HandleFunc("GET /api/v1/assignments/{id}/results", a.requireAuth(a.listAssignmentResults))
	a.mux.HandleFunc("GET /api/v1/assignments/{id}/results/export", a.requireAuth(a.exportAssignmentResults))
	a.mux.HandleFunc("GET /api/v1/assignments/{id}/questions", a.requireAuth(a.listQuestions))
	a.mux.HandleFunc("POST /api/v1/assignments/{id}/questions", a.requireAuth(a.createQuestion))
	a.mux.HandleFunc("GET /api/v1/assignments/{id}/questions/export", a.requireAuth(a.exportAssignmentQuestions))
	a.mux.HandleFunc("POST /api/v1/assignments/{id}/questions/import", a.requireAuth(a.importAssignmentQuestions))
	a.mux.HandleFunc("GET /api/v1/question-import-template", a.requireAuth(a.questionImportTemplate))
	a.mux.HandleFunc("GET /api/v1/questions/{id}", a.requireAuth(a.getQuestion))
	a.mux.HandleFunc("PUT /api/v1/questions/{id}", a.requireAuth(a.updateQuestion))
	a.mux.HandleFunc("DELETE /api/v1/questions/{id}", a.requireAuth(a.deleteQuestion))
	a.mux.HandleFunc("GET /api/v1/questions/{id}/resource-limit", a.requireAuth(a.getQuestionResourceLimit))
	a.mux.HandleFunc("PUT /api/v1/questions/{id}/resource-limit", a.requireAuth(a.putQuestionResourceLimit))
	a.mux.HandleFunc("GET /api/v1/questions/{id}/testcases", a.requireAuth(a.listQuestionTestCases))
	a.mux.HandleFunc("POST /api/v1/questions/{id}/testcases", a.requireAuth(a.createQuestionTestCase))
	a.mux.HandleFunc("GET /api/v1/questions/{id}/testcases/export", a.requireAuth(a.exportQuestionTestCases))
	a.mux.HandleFunc("POST /api/v1/questions/{id}/testcases/import", a.requireAuth(a.importQuestionTestCases))
	a.mux.HandleFunc("PUT /api/v1/testcases/{id}", a.requireAuth(a.updateTestCase))
	a.mux.HandleFunc("DELETE /api/v1/testcases/{id}", a.requireAuth(a.deleteTestCase))
	a.mux.HandleFunc("GET /api/v1/admin/users", a.requireAdmin(a.listUsers))
	a.mux.HandleFunc("POST /api/v1/admin/users/import", a.requireAdmin(a.importUsers))
	a.mux.HandleFunc("POST /api/v1/admin/users/{id}/password-reset", a.requireAdmin(a.resetUserPassword))
	a.mux.HandleFunc("PUT /api/v1/admin/users/{id}/disabled", a.requireAdmin(a.setUserDisabled))
	a.mux.HandleFunc("GET /api/v1/admin/audit-logs", a.requireAdmin(a.listAuditLogs))
	a.mux.HandleFunc("GET /api/v1/admin/queue", a.requireAdmin(a.getQueue))
	a.mux.HandleFunc("GET /api/v1/admin/rate-limits", a.requireAdmin(a.getRateLimits))
	a.mux.HandleFunc("PUT /api/v1/admin/rate-limits", a.requireAdmin(a.putRateLimits))
	a.mux.HandleFunc("PUT /api/v1/admin/users/{id}/role", a.requireAuth(a.updateRole))
	a.mux.HandleFunc("/api/v1/", func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusNotFound, "not_found", "Endpoint tidak ditemukan.")
	})
}

type authenticatedHandler func(http.ResponseWriter, *http.Request, auth.User)

func (a *API) requireAuth(next authenticatedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		fields := strings.Fields(r.Header.Get("Authorization"))
		if len(fields) != 2 || !strings.EqualFold(fields[0], "Bearer") {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Autentikasi diperlukan.")
			return
		}
		userID, err := a.tokens.ParseAccessToken(fields[1])
		if err != nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Access token tidak valid atau kedaluwarsa.")
			return
		}
		user, err := a.store.UserByID(r.Context(), userID)
		if errors.Is(err, auth.ErrNotFound) {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Access token tidak valid.")
			return
		}
		if err != nil {
			internalError(w, "load authenticated user", err)
			return
		}
		if user.Disabled {
			// 401, not 403: the dashboard then tries to renew the session, which fails, and it
			// returns to the login page.
			writeError(w, http.StatusUnauthorized, "account_disabled", "Akun ini dinonaktifkan.")
			return
		}
		if user.MustChangePassword && !allowedBeforePasswordChange(r) {
			writeError(w, http.StatusForbidden, "password_change_required", "Ganti kata sandi sementara Anda terlebih dahulu.")
			return
		}
		next(w, r, user)
	}
}

// allowedBeforePasswordChange reports whether a request may pass for an account that still has a
// one-time password (users.must_change_password): reading its own profile, which the dashboard needs
// to know what to ask for, and changing its password, which ends the state. Signing out and
// refreshing a session do not go through requireAuth. This is the check that holds; the dashboard's
// own page for it is only the way to get there.
func allowedBeforePasswordChange(r *http.Request) bool {
	switch r.URL.Path {
	case "/api/v1/users/me":
		return r.Method == http.MethodGet
	case "/api/v1/users/me/password":
		return r.Method == http.MethodPut
	}
	return false
}

func (a *API) requireAdmin(next authenticatedHandler) http.HandlerFunc {
	return a.requireAuth(func(w http.ResponseWriter, r *http.Request, user auth.User) {
		if user.Role != auth.RoleAdmin {
			writeError(w, http.StatusForbidden, "forbidden", "Akses hanya untuk administrator.")
			return
		}
		next(w, r, user)
	})
}

func (a *API) register(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	request.Name = strings.TrimSpace(request.Name)
	request.Email = strings.ToLower(strings.TrimSpace(request.Email))
	if request.Name == "" || utf8.RuneCountInString(request.Name) > maxUserNameLength ||
		!validEmail(request.Email) || request.Password == "" || len(request.Password) > 1024 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Nama wajib diisi dan maksimal 200 karakter; email dan kata sandi harus valid.")
		return
	}
	if !checkPasswordPolicy(w, request.Password, request.Name, request.Email) {
		return
	}
	exists, err := a.store.EmailExists(r.Context(), request.Email)
	if err != nil {
		internalError(w, "check registration email", err)
		return
	}
	if exists {
		writeError(w, http.StatusConflict, "email_already_exists", "Email sudah terdaftar.")
		return
	}
	passwordHash, err := auth.HashPasswordContext(r.Context(), request.Password)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Kata sandi tidak valid.")
		return
	}
	user, err := a.store.CreateUser(r.Context(), request.Name, request.Email, passwordHash, auth.RoleStudent)
	if errors.Is(err, auth.ErrEmailTaken) {
		writeError(w, http.StatusConflict, "email_already_exists", "Email sudah terdaftar.")
		return
	}
	if err != nil {
		internalError(w, "register user", err)
		return
	}
	writeJSON(w, http.StatusCreated, user)
}

func (a *API) login(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.Password == "" || len(request.Password) > 1024 {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "Email atau kata sandi tidak valid.")
		return
	}
	email := strings.ToLower(strings.TrimSpace(request.Email))
	client := clientAddress(r)
	if a.refuseThrottledLogin(w, client, email) {
		return
	}
	dummyHash, err := getDummyPasswordHash(r.Context())
	if err != nil {
		internalError(w, "prepare login password verification", err)
		return
	}
	user, passwordHash, err := a.store.UserByEmail(r.Context(), email)
	if err != nil && !errors.Is(err, auth.ErrInvalidLogin) {
		internalError(w, "load login user", err)
		return
	}
	if errors.Is(err, auth.ErrInvalidLogin) {
		passwordHash = dummyHash
	}
	valid, hashErr := auth.VerifyPasswordContext(r.Context(), passwordHash, request.Password)
	// Checked again after the slow part: attempts sent at the same time all passed the first check.
	if a.refuseThrottledLogin(w, client, email) {
		return
	}
	if err != nil || hashErr != nil || !valid {
		if hashErr == nil {
			a.logins.Fail(client, email)
		}
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "Email atau kata sandi tidak valid.")
		return
	}
	a.logins.Succeed(client, email)
	// Said only after the password was right, so it does not tell anyone which addresses exist.
	if user.Disabled {
		writeError(w, http.StatusForbidden, "account_disabled", "Akun Anda dinonaktifkan. Hubungi administrator.")
		return
	}
	accessToken, refreshToken, err := a.issueSession(r, user, passwordHash)
	if errors.Is(err, auth.ErrInvalidLogin) {
		// The password was changed or the account disabled while this request was being checked.
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "Email atau kata sandi tidak valid.")
		return
	}
	if err != nil {
		internalError(w, "issue login session", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"access_token":  accessToken,
		"refresh_token": refreshToken,
		"user":          user,
	})
}

// refuseThrottledLogin answers 429 with Retry-After and returns true when the client has sent too many
// wrong passwords for the address. It does so for an unknown address as well, so it does not tell anyone
// which addresses exist.
func (a *API) refuseThrottledLogin(w http.ResponseWriter, client, email string) bool {
	wait := a.logins.Wait(client, email)
	if wait <= 0 {
		return false
	}
	w.Header().Set("Retry-After", strconv.FormatInt(retryAfterSeconds(wait), 10))
	writeError(w, http.StatusTooManyRequests, "too_many_login_attempts",
		"Terlalu banyak percobaan masuk yang gagal. Coba lagi beberapa menit lagi.")
	return true
}

// clientAddress is the address the request came from. Nginx runs on the same host and names the client in
// X-Real-IP (infra/nginx). The header counts only when the connection is from this host: anyone who
// reaches the port directly could write whatever they like in it.
func clientAddress(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	if peer := net.ParseIP(host); peer != nil && peer.IsLoopback() {
		if forwarded := net.ParseIP(r.Header.Get("X-Real-IP")); forwarded != nil {
			return forwarded.String()
		}
	}
	return host
}

func (a *API) refresh(w http.ResponseWriter, r *http.Request) {
	var request struct {
		RefreshToken string `json:"refresh_token"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.RefreshToken == "" {
		writeError(w, http.StatusUnauthorized, "invalid_refresh_token", "Refresh token tidak valid.")
		return
	}
	nextRefresh, err := auth.NewRefreshToken()
	if err != nil {
		internalError(w, "generate refresh token", err)
		return
	}
	user, err := a.store.RotateRefreshToken(
		r.Context(),
		auth.HashRefreshToken(request.RefreshToken),
		auth.HashRefreshToken(nextRefresh),
		time.Now().Add(auth.RefreshTokenTTL),
	)
	if errors.Is(err, auth.ErrInvalidRefresh) {
		writeError(w, http.StatusUnauthorized, "invalid_refresh_token", "Refresh token tidak valid atau kedaluwarsa.")
		return
	}
	if err != nil {
		internalError(w, "rotate refresh token", err)
		return
	}
	accessToken, err := a.tokens.IssueAccessToken(user)
	if err != nil {
		internalError(w, "issue refreshed access token", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"access_token":  accessToken,
		"refresh_token": nextRefresh,
	})
}

func (a *API) logout(w http.ResponseWriter, r *http.Request) {
	var request struct {
		RefreshToken string `json:"refresh_token"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.RefreshToken != "" {
		if err := a.store.RevokeRefreshToken(r.Context(), auth.HashRefreshToken(request.RefreshToken)); err != nil {
			internalError(w, "logout user", err)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) getMe(w http.ResponseWriter, _ *http.Request, user auth.User) {
	writeJSON(w, http.StatusOK, user)
}

func (a *API) updateMe(w http.ResponseWriter, r *http.Request, user auth.User) {
	var request struct {
		Name string `json:"name"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	request.Name = strings.TrimSpace(request.Name)
	if request.Name == "" || utf8.RuneCountInString(request.Name) > maxUserNameLength {
		writeError(w, http.StatusBadRequest, "invalid_request", "Nama wajib diisi dan maksimal 200 karakter.")
		return
	}
	updated, err := a.store.UpdateName(r.Context(), user.ID, request.Name)
	if errors.Is(err, auth.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "Pengguna tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "update profile name", err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (a *API) changePassword(w http.ResponseWriter, r *http.Request, user auth.User) {
	var request struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.CurrentPassword == "" || request.NewPassword == "" || len(request.NewPassword) > 1024 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Kata sandi lama dan baru wajib diisi.")
		return
	}
	_, passwordHash, err := a.store.UserByEmail(r.Context(), user.Email)
	if err != nil {
		internalError(w, "load password for verification", err)
		return
	}
	valid, err := auth.VerifyPasswordContext(r.Context(), passwordHash, request.CurrentPassword)
	if err != nil {
		internalError(w, "verify current password", err)
		return
	}
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_password", "Kata sandi lama tidak sesuai.")
		return
	}
	if !checkPasswordPolicy(w, request.NewPassword, user.Name, user.Email) {
		return
	}
	if request.NewPassword == request.CurrentPassword {
		writeError(w, http.StatusBadRequest, "invalid_request", "Kata sandi baru harus berbeda dari kata sandi lama.")
		return
	}
	newHash, err := auth.HashPasswordContext(r.Context(), request.NewPassword)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Kata sandi baru tidak valid.")
		return
	}
	if err := a.store.ChangePassword(r.Context(), user.ID, newHash); err != nil {
		if errors.Is(err, auth.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "Pengguna tidak ditemukan.")
			return
		}
		internalError(w, "change password", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) createWSTicket(w http.ResponseWriter, r *http.Request, user auth.User) {
	var request struct {
		SubmissionID json.RawMessage `json:"submission_id"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	submissionID, err := parseID(request.SubmissionID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "submission_id harus berupa ID positif.")
		return
	}
	ownerID, err := a.store.SubmissionOwner(r.Context(), submissionID)
	if errors.Is(err, auth.ErrNotFound) || (err == nil && ownerID != user.ID) {
		writeError(w, http.StatusNotFound, "not_found", "Submission tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "check WebSocket ticket submission owner", err)
		return
	}
	ticket, _, err := a.tickets.Issue(user.ID, submissionID)
	if err != nil {
		internalError(w, "issue WebSocket ticket", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"ticket": ticket})
}

// maxUserQueryRunes bounds the search text of GET /admin/users.
const maxUserQueryRunes = 100

// userFilter reads q (a part of the name or email) and role of GET /admin/users. It writes the 400
// itself and returns false when one is invalid.
func userFilter(w http.ResponseWriter, r *http.Request) (auth.UserFilter, bool) {
	query := r.URL.Query()
	filter := auth.UserFilter{Query: strings.TrimSpace(query.Get("q")), Role: query.Get("role")}
	if utf8.RuneCountInString(filter.Query) > maxUserQueryRunes {
		writeError(w, http.StatusBadRequest, "invalid_filter", "q maksimal 100 karakter.")
		return auth.UserFilter{}, false
	}
	switch filter.Role {
	case "", auth.RoleStudent, auth.RoleLecturer, auth.RoleAdmin:
	default:
		writeError(w, http.StatusBadRequest, "invalid_filter", "role harus STUDENT, LECTURER, atau ADMIN.")
		return auth.UserFilter{}, false
	}
	return filter, true
}

func (a *API) listUsers(w http.ResponseWriter, r *http.Request, _ auth.User) {
	page, pageSize, ok := parsePage(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_pagination", "page dan page_size harus bilangan bulat positif; page_size maksimal 100.")
		return
	}
	filter, ok := userFilter(w, r)
	if !ok {
		return
	}
	result, err := a.store.ListUsers(r.Context(), page, pageSize, filter)
	if err != nil {
		internalError(w, "list admin users", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) updateRole(w http.ResponseWriter, r *http.Request, actor auth.User) {
	if actor.Role != auth.RoleAdmin {
		if err := a.store.RecordDeniedRoleChange(r.Context(), actor.ID, r.PathValue("id")); err != nil {
			internalError(w, "record denied role change", err)
			return
		}
		writeError(w, http.StatusForbidden, "forbidden", "Akses hanya untuk administrator.")
		return
	}
	userID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || userID <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "ID pengguna tidak valid.")
		return
	}
	var request struct {
		Role string `json:"role"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.Role != auth.RoleStudent && request.Role != auth.RoleLecturer && request.Role != auth.RoleAdmin {
		writeError(w, http.StatusBadRequest, "invalid_role", "Peran pengguna tidak valid.")
		return
	}
	user, err := a.store.SetRole(r.Context(), actor.ID, userID, request.Role)
	switch {
	case errors.Is(err, auth.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "Pengguna tidak ditemukan.")
	case errors.Is(err, auth.ErrLastAdmin):
		writeError(w, http.StatusConflict, "last_admin", "Administrator aktif terakhir tidak dapat diturunkan perannya.")
	case err != nil:
		internalError(w, "update user role", err)
	default:
		writeJSON(w, http.StatusOK, user)
	}
}

// checkPasswordPolicy answers 400 weak_password, with the reason, and returns false when the password
// chosen by a person does not meet the policy of auth.CheckNewPassword.
func checkPasswordPolicy(w http.ResponseWriter, password, name, email string) bool {
	err := auth.CheckNewPassword(password, name, email)
	var policy *auth.PolicyError
	if errors.As(err, &policy) {
		writeError(w, http.StatusBadRequest, "weak_password", policy.Message)
		return false
	}
	if err != nil {
		internalError(w, "check the password policy", err)
		return false
	}
	return true
}

// resetUserPassword gives an account a new one-time password (admin only), for a person who forgot
// theirs. It works like an imported account: the password is random, shown in this answer only
// (Cache-Control: no-store), stored as a hash, and must be replaced at the next login. Every refresh
// token of the account is revoked, so a session that someone else may hold ends, and the audit log
// records who reset whom (PASSWORD_RESET), never the password. An administrator cannot reset their own
// password here: that would lock them out of the page that does it; the profile page changes it.
func (a *API) resetUserPassword(w http.ResponseWriter, r *http.Request, admin auth.User) {
	userID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || userID <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "ID pengguna tidak valid.")
		return
	}
	if userID == admin.ID {
		writeError(w, http.StatusBadRequest, "invalid_request", "Ganti kata sandi Anda sendiri lewat halaman profil.")
		return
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
	user, err := a.store.ResetPassword(r.Context(), admin.ID, userID, hash)
	if errors.Is(err, auth.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "Pengguna tidak ditemukan.")
		return
	}
	if err != nil {
		internalError(w, "reset a password", err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"user": user, "password": password})
}

func getDummyPasswordHash(ctx context.Context) (string, error) {
	dummyPasswordHashMu.Lock()
	if dummyPasswordHash != "" {
		hash := dummyPasswordHash
		dummyPasswordHashMu.Unlock()
		return hash, nil
	}
	dummyPasswordHashMu.Unlock()

	hash, err := auth.HashPasswordContext(ctx, "fixed dummy password for unknown login")
	if err != nil {
		return "", err
	}
	dummyPasswordHashMu.Lock()
	if dummyPasswordHash == "" {
		dummyPasswordHash = hash
	}
	hash = dummyPasswordHash
	dummyPasswordHashMu.Unlock()
	return hash, nil
}

func (a *API) issueSession(r *http.Request, user auth.User, verifiedHash string) (string, string, error) {
	accessToken, err := a.tokens.IssueAccessToken(user)
	if err != nil {
		return "", "", err
	}
	refreshToken, err := auth.NewRefreshToken()
	if err != nil {
		return "", "", err
	}
	err = a.store.StartSession(
		r.Context(), user.ID, verifiedHash, auth.HashRefreshToken(refreshToken), time.Now().Add(auth.RefreshTokenTTL),
	)
	if err != nil {
		return "", "", err
	}
	return accessToken, refreshToken, nil
}

func decodeJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBytes)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Body JSON tidak valid.")
		return false
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid_request", "Body JSON harus berisi satu objek.")
		return false
	}
	return true
}

func validEmail(email string) bool {
	if len(email) > 254 || strings.Count(email, "@") != 1 {
		return false
	}
	parts := strings.SplitN(email, "@", 2)
	return parts[0] != "" && strings.Contains(parts[1], ".") &&
		!strings.HasPrefix(parts[1], ".") && !strings.HasSuffix(parts[1], ".")
}

func parsePage(r *http.Request) (int, int, bool) {
	page := 1
	pageSize := 50
	var err error
	if value := r.URL.Query().Get("page"); value != "" {
		page, err = strconv.Atoi(value)
		if err != nil || page < 1 {
			return 0, 0, false
		}
	}
	if value := r.URL.Query().Get("page_size"); value != "" {
		pageSize, err = strconv.Atoi(value)
		if err != nil || pageSize < 1 || pageSize > 100 {
			return 0, 0, false
		}
	}
	maxInt := int(^uint(0) >> 1)
	if page > maxInt/pageSize {
		return 0, 0, false
	}
	return page, pageSize, true
}

func parseID(raw json.RawMessage) (int64, error) {
	var stringID string
	if err := json.Unmarshal(raw, &stringID); err == nil {
		id, err := strconv.ParseInt(stringID, 10, 64)
		if err != nil || id <= 0 {
			return 0, errors.New("invalid ID")
		}
		return id, nil
	}
	var numericID int64
	if err := json.Unmarshal(raw, &numericID); err != nil || numericID <= 0 {
		return 0, errors.New("invalid ID")
	}
	return numericID, nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(payload); err != nil {
		log.Printf("write JSON response: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]string{"code": code, "message": message},
	})
}

func internalError(w http.ResponseWriter, operation string, err error) {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && (pgErr.Code == "23503" || pgErr.Code == "23001") {
		writeError(w, http.StatusConflict, "conflict", "Operasi ditolak karena data terkait masih digunakan.")
		return
	}
	// PostgreSQL text holds neither a NUL character nor bytes that are not UTF-8. Such text comes from the
	// request, because everything the server writes itself is clean, so it is the client's mistake.
	if errors.As(err, &pgErr) && (pgErr.Code == "22021" || pgErr.Code == "22P05") {
		writeError(w, http.StatusBadRequest, "invalid_request", "Permintaan memuat karakter yang tidak dapat disimpan.")
		return
	}
	log.Printf("%s: %v", operation, err)
	writeError(w, http.StatusInternalServerError, "internal_error", "Terjadi kesalahan pada server.")
}
