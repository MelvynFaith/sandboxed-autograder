package auth

const (
	RoleStudent  = "STUDENT"
	RoleLecturer = "LECTURER"
	RoleAdmin    = "ADMIN"
)

type User struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
	Role  string `json:"role"`
	// MustChangePassword is true for an account whose password an administrator generated: the API
	// refuses everything but reading the profile and changing the password until its owner does.
	MustChangePassword bool `json:"must_change_password"`
	// Disabled is true while an administrator has disabled the account (users.disabled_at): it cannot
	// log in, refresh or call the API until it is enabled again.
	Disabled bool `json:"disabled"`
}

type UserPage struct {
	Items    []User `json:"items"`
	Page     int    `json:"page"`
	PageSize int    `json:"page_size"`
	HasNext  bool   `json:"has_next"`
}
