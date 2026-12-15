package api

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
)

// setUserDisabled disables or enables an account (admin only). A disabled account cannot log in,
// cannot renew a session and is refused on every request, but nothing is deleted: its courses,
// submissions and grades stay, and enabling it restores access. Disabling ends its sessions by
// revoking its refresh tokens, and both directions write an audit row naming the administrator
// (USER_DISABLED, USER_ENABLED). An administrator cannot disable their own account, and the last
// active administrator cannot be disabled: either would leave nobody who can enable accounts again.
// Asking for the state the account is in already succeeds and changes nothing.
func (a *API) setUserDisabled(w http.ResponseWriter, r *http.Request, admin auth.User) {
	userID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || userID <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "ID pengguna tidak valid.")
		return
	}
	var request struct {
		Disabled *bool `json:"disabled"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.Disabled == nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Isian disabled wajib diisi dengan true atau false.")
		return
	}
	user, err := a.store.SetDisabled(r.Context(), admin.ID, userID, *request.Disabled)
	switch {
	case errors.Is(err, auth.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "Pengguna tidak ditemukan.")
	case errors.Is(err, auth.ErrSelfDisable):
		writeError(w, http.StatusConflict, "cannot_disable_self", "Anda tidak dapat menonaktifkan akun Anda sendiri.")
	case errors.Is(err, auth.ErrLastAdmin):
		writeError(w, http.StatusConflict, "last_admin", "Administrator aktif terakhir tidak dapat dinonaktifkan.")
	case err != nil:
		internalError(w, "change account status", err)
	default:
		writeJSON(w, http.StatusOK, user)
	}
}
