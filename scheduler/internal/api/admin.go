package api

import (
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/health"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/settings"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/submissions"
)

var invalidSettingsMessage = fmt.Sprintf(
	"max_active_submissions, min_submission_interval_s, dan max_submissions_per_assignment wajib "+
		"diisi bilangan bulat; max_active_submissions dan max_submissions_per_assignment 0 sampai %d, "+
		"min_submission_interval_s 0 sampai %d detik; 0 mematikan aturan tersebut.",
	settings.MaxCount, settings.MaxInterval)

// queueStatus is the response of GET /api/v1/admin/queue (FR-13, US-21). QueueDepth and Workers are
// the numbers /healthz reports; Submissions comes from the database.
type queueStatus struct {
	QueueDepth  int                      `json:"queue_depth"`
	Workers     health.WorkerCount       `json:"workers"`
	Submissions submissions.ActiveCounts `json:"submissions"`
}

// rateLimits is the body and the response of /api/v1/admin/rate-limits (FR-14).
type rateLimits struct {
	MaxActiveSubmissions        int `json:"max_active_submissions"`
	MinSubmissionIntervalS      int `json:"min_submission_interval_s"`
	MaxSubmissionsPerAssignment int `json:"max_submissions_per_assignment"`
}

// rateLimitsRequest has pointers so that a missing field is refused instead of read as 0, which
// would quietly switch its rule off.
type rateLimitsRequest struct {
	MaxActiveSubmissions        *int `json:"max_active_submissions"`
	MinSubmissionIntervalS      *int `json:"min_submission_interval_s"`
	MaxSubmissionsPerAssignment *int `json:"max_submissions_per_assignment"`
}

func rateLimitsOf(s settings.Settings) rateLimits {
	return rateLimits{
		MaxActiveSubmissions:        s.MaxActiveSubmissions,
		MinSubmissionIntervalS:      s.MinSubmissionIntervalS,
		MaxSubmissionsPerAssignment: s.MaxSubmissionsPerAssignment,
	}
}

// eventTypePattern is the shape of an audit event name (SANDBOX_VIOLATION, ROLE_CHANGED, ...).
var eventTypePattern = regexp.MustCompile(`^[A-Z][A-Z0-9_]{0,63}$`)

// auditFilter reads event_type, from and to of GET /admin/audit-logs. from and to are RFC 3339 instants;
// from is inclusive and to exclusive. It writes the 400 itself and returns false when one is invalid.
func auditFilter(w http.ResponseWriter, r *http.Request) (audit.Filter, bool) {
	query := r.URL.Query()
	filter := audit.Filter{EventType: query.Get("event_type")}
	if filter.EventType != "" && !eventTypePattern.MatchString(filter.EventType) {
		writeError(w, http.StatusBadRequest, "invalid_filter", "event_type harus berupa nama peristiwa huruf besar, misalnya ROLE_CHANGED.")
		return audit.Filter{}, false
	}
	for name, target := range map[string]**time.Time{"from": &filter.From, "to": &filter.To} {
		value := query.Get(name)
		if value == "" {
			continue
		}
		instant, err := time.Parse(time.RFC3339, value)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_filter", name+" harus berupa waktu RFC 3339, misalnya 2026-12-01T00:00:00+07:00.")
			return audit.Filter{}, false
		}
		*target = &instant
	}
	if filter.From != nil && filter.To != nil && !filter.From.Before(*filter.To) {
		writeError(w, http.StatusBadRequest, "invalid_filter", "from harus lebih awal dari to.")
		return audit.Filter{}, false
	}
	return filter, true
}

func (a *API) listAuditLogs(w http.ResponseWriter, r *http.Request, _ auth.User) {
	page, pageSize, ok := parsePage(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_pagination", "page dan page_size harus bilangan bulat positif; page_size maksimal 100.")
		return
	}
	filter, ok := auditFilter(w, r)
	if !ok {
		return
	}
	result, err := a.auditLogs.List(r.Context(), page, pageSize, filter)
	if err != nil {
		internalError(w, "list audit logs", err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) getQueue(w http.ResponseWriter, r *http.Request, _ auth.User) {
	counts, err := a.submissions.CountActive(r.Context())
	if err != nil {
		internalError(w, "count active submissions", err)
		return
	}
	workers, depth := a.checker.Capacity()
	writeJSON(w, http.StatusOK, queueStatus{QueueDepth: depth, Workers: workers, Submissions: counts})
}

func (a *API) getRateLimits(w http.ResponseWriter, r *http.Request, _ auth.User) {
	current, err := a.settings.Get(r.Context())
	if err != nil {
		internalError(w, "get rate limits", err)
		return
	}
	writeJSON(w, http.StatusOK, rateLimitsOf(current))
}

// putRateLimits saves new FR-14 thresholds. Uploads read them on every request, so the next upload
// is checked against them. settings.Update writes the SETTINGS_CHANGED audit row naming the admin.
func (a *API) putRateLimits(w http.ResponseWriter, r *http.Request, admin auth.User) {
	var request rateLimitsRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.MaxActiveSubmissions == nil || request.MinSubmissionIntervalS == nil ||
		request.MaxSubmissionsPerAssignment == nil {
		writeError(w, http.StatusBadRequest, "invalid_settings", invalidSettingsMessage)
		return
	}
	saved, err := a.settings.Update(r.Context(), admin.ID, settings.Settings{
		MaxActiveSubmissions:        *request.MaxActiveSubmissions,
		MinSubmissionIntervalS:      *request.MinSubmissionIntervalS,
		MaxSubmissionsPerAssignment: *request.MaxSubmissionsPerAssignment,
	})
	if errors.Is(err, settings.ErrInvalid) {
		writeError(w, http.StatusBadRequest, "invalid_settings", invalidSettingsMessage)
		return
	}
	if err != nil {
		internalError(w, "update rate limits", err)
		return
	}
	writeJSON(w, http.StatusOK, rateLimitsOf(saved))
}
