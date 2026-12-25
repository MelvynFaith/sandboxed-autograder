package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrEmailTaken     = errors.New("email already registered")
	ErrInvalidLogin   = errors.New("invalid email or password")
	ErrInvalidRefresh = errors.New("invalid or expired refresh token")
	ErrNotFound       = errors.New("not found")
	ErrIncorrectPass  = errors.New("current password is incorrect")

	// ErrSelfDisable means an administrator tried to disable their own account.
	ErrSelfDisable = errors.New("an administrator cannot disable their own account")
	// ErrLastAdmin means disabling or demoting the account would leave no active administrator.
	ErrLastAdmin = errors.New("the last active administrator cannot be disabled or demoted")
)

type Store struct {
	pool *pgxpool.Pool
}

func NewStore(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

func (s *Store) CreateUser(ctx context.Context, name, email, passwordHash, role string) (User, error) {
	user, err := scanUser(s.pool.QueryRow(ctx, `
		INSERT INTO users (name, email, password_hash, role)
		VALUES ($1, $2, $3, $4)
		RETURNING id, name, email, role, must_change_password, disabled_at IS NOT NULL
	`, name, email, passwordHash, role))
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "users_email_key" {
			return User{}, ErrEmailTaken
		}
		return User{}, fmt.Errorf("create user: %w", err)
	}
	return user, nil
}

// ExistingEmails returns those of emails that already have an account. The addresses must be lower case.
func (s *Store) ExistingEmails(ctx context.Context, emails []string) (map[string]struct{}, error) {
	rows, err := s.pool.Query(ctx, `SELECT email FROM users WHERE email = ANY($1)`, emails)
	if err != nil {
		return nil, fmt.Errorf("find existing user emails: %w", err)
	}
	defer rows.Close()
	found := make(map[string]struct{})
	for rows.Next() {
		var email string
		if err := rows.Scan(&email); err != nil {
			return nil, fmt.Errorf("scan existing user email: %w", err)
		}
		found[email] = struct{}{}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read existing user emails: %w", err)
	}
	return found, nil
}

// NewUser is one account for ImportUsers. PasswordHash is the hash of a one-time password.
type NewUser struct {
	Name         string
	Email        string
	PasswordHash string
	Role         string
}

// EventUsersImported is the audit event of an account import. Its detail holds counts only, never a
// password.
const EventUsersImported = "USERS_IMPORTED"

// ImportUsers creates the accounts in one transaction, each flagged must_change_password, and returns
// the emails it created. An address that gained an account since the caller looked is skipped, not an
// error. skipped is the number of rows the caller left out (invalid, or an address that already had an
// account); with the ones skipped here it only goes into the audit row, which names the administrator
// and is written in the same transaction (FR-12). Nothing is written when no account was created.
func (s *Store) ImportUsers(ctx context.Context, actorID int64, users []NewUser, skipped int) (map[string]struct{}, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin user import: %w", err)
	}
	defer tx.Rollback(ctx)
	created := make(map[string]struct{}, len(users))
	for _, user := range users {
		tag, err := tx.Exec(ctx, `
			INSERT INTO users (name, email, password_hash, role, must_change_password)
			VALUES ($1, $2, $3, $4, true)
			ON CONFLICT (email) DO NOTHING
		`, user.Name, user.Email, user.PasswordHash, user.Role)
		if err != nil {
			return nil, fmt.Errorf("import user: %w", err)
		}
		if tag.RowsAffected() == 1 {
			created[user.Email] = struct{}{}
		}
	}
	if len(created) > 0 {
		detail, err := json.Marshal(struct {
			Created int `json:"created"`
			Skipped int `json:"skipped"`
		}{Created: len(created), Skipped: skipped + len(users) - len(created)})
		if err != nil {
			return nil, fmt.Errorf("encode user import audit detail: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO audit_logs (user_id, event_type, detail) VALUES ($1, $2, $3)
		`, actorID, EventUsersImported, string(detail)); err != nil {
			return nil, fmt.Errorf("record user import: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit user import: %w", err)
	}
	return created, nil
}

func (s *Store) EmailExists(ctx context.Context, email string) (bool, error) {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)`, email).Scan(&exists); err != nil {
		return false, fmt.Errorf("check user email: %w", err)
	}
	return exists, nil
}

func (s *Store) UserByEmail(ctx context.Context, email string) (User, string, error) {
	var user User
	var passwordHash string
	err := s.pool.QueryRow(ctx, `
		SELECT id, name, email, role, must_change_password, disabled_at IS NOT NULL, password_hash FROM users WHERE email = $1
	`, email).Scan(&user.ID, &user.Name, &user.Email, &user.Role, &user.MustChangePassword, &user.Disabled, &passwordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, "", ErrInvalidLogin
	}
	if err != nil {
		return User{}, "", fmt.Errorf("get user by email: %w", err)
	}
	return user, passwordHash, nil
}

func (s *Store) UserByID(ctx context.Context, id int64) (User, error) {
	user, err := scanUser(s.pool.QueryRow(ctx, `
		SELECT id, name, email, role, must_change_password, disabled_at IS NOT NULL FROM users WHERE id = $1
	`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("get user by ID: %w", err)
	}
	return user, nil
}

func (s *Store) UpdateName(ctx context.Context, id int64, name string) (User, error) {
	user, err := scanUser(s.pool.QueryRow(ctx, `
		UPDATE users SET name = $2 WHERE id = $1 RETURNING id, name, email, role, must_change_password, disabled_at IS NOT NULL
	`, id, name))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("update user name: %w", err)
	}
	return user, nil
}

// StartSession stores the refresh token of a new login. verifiedHash is the password hash the login was
// checked against. Checking takes a while, and in that time the password may be changed or reset, or the
// account disabled, each of which revokes the refresh tokens that exist: a token stored after that would
// outlive it. So the token is stored only while the account still has that hash and is active, and
// ErrInvalidLogin is returned otherwise. FOR SHARE waits for a change in progress and then sees it.
func (s *Store) StartSession(ctx context.Context, userID int64, verifiedHash, tokenHash string, expiresAt time.Time) error {
	tag, err := s.pool.Exec(ctx, `
		WITH account AS (
			SELECT id FROM users
			WHERE id = $1 AND password_hash = $2 AND disabled_at IS NULL
			FOR SHARE
		)
		INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
		SELECT id, $3, $4 FROM account
	`, userID, verifiedHash, tokenHash, expiresAt)
	if err != nil {
		return fmt.Errorf("start session: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrInvalidLogin
	}
	return nil
}

// DeleteExpiredRefreshTokens removes the refresh tokens that expired before the given time and returns
// how many. Every login and every renewal adds a row, and an expired one can never be used again.
func (s *Store) DeleteExpiredRefreshTokens(ctx context.Context, before time.Time) (int64, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM refresh_tokens WHERE expires_at < $1`, before)
	if err != nil {
		return 0, fmt.Errorf("delete expired refresh tokens: %w", err)
	}
	return tag.RowsAffected(), nil
}

func (s *Store) RotateRefreshToken(ctx context.Context, oldHash, newHash string, expiresAt time.Time) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin refresh rotation: %w", err)
	}
	defer tx.Rollback(ctx)

	var userID int64
	err = tx.QueryRow(ctx, `
		SELECT user_id FROM refresh_tokens
		WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
	`, oldHash).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrInvalidRefresh
	}
	if err != nil {
		return User{}, fmt.Errorf("load refresh token user: %w", err)
	}
	// FOR SHARE waits for an administrator who is disabling the account and then sees the result, so
	// a session cannot be renewed once the account is disabled.
	var disabled bool
	err = tx.QueryRow(ctx, `SELECT disabled_at IS NOT NULL FROM users WHERE id = $1 FOR SHARE`, userID).Scan(&disabled)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && disabled) {
		return User{}, ErrInvalidRefresh
	}
	if err != nil {
		return User{}, fmt.Errorf("lock refresh token user: %w", err)
	}

	err = tx.QueryRow(ctx, `
		UPDATE refresh_tokens
		SET revoked_at = now()
		WHERE token_hash = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()
		RETURNING user_id
	`, oldHash, userID).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrInvalidRefresh
	}
	if err != nil {
		return User{}, fmt.Errorf("revoke rotated refresh token: %w", err)
	}

	user, err := scanUser(tx.QueryRow(ctx, `
		SELECT id, name, email, role, must_change_password, disabled_at IS NOT NULL FROM users WHERE id = $1
	`, userID))
	if err != nil {
		return User{}, fmt.Errorf("load refresh token user: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)
	`, userID, newHash, expiresAt); err != nil {
		return User{}, fmt.Errorf("insert rotated refresh token: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit refresh rotation: %w", err)
	}
	return user, nil
}

func (s *Store) RevokeRefreshToken(ctx context.Context, hash string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin refresh token revocation: %w", err)
	}
	defer tx.Rollback(ctx)

	var userID int64
	err = tx.QueryRow(ctx, `
		SELECT user_id FROM refresh_tokens
		WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
	`, hash).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("load refresh token owner: %w", err)
	}
	var lockedUserID int64
	err = tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 FOR SHARE`, userID).Scan(&lockedUserID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("lock refresh token owner: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE refresh_tokens
		SET revoked_at = now()
		WHERE user_id = $1 AND revoked_at IS NULL
	`, userID); err != nil {
		return fmt.Errorf("revoke refresh tokens: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit refresh token revocation: %w", err)
	}
	return nil
}

func (s *Store) RecordDeniedRoleChange(ctx context.Context, actorID int64, targetID string) error {
	detail, err := json.Marshal(struct {
		TargetUserID string `json:"target_user_id"`
	}{TargetUserID: targetID})
	if err != nil {
		return fmt.Errorf("encode denied role-change audit detail: %w", err)
	}
	if _, err := s.pool.Exec(ctx, `
		INSERT INTO audit_logs (user_id, event_type, detail)
		VALUES ($1, 'ROLE_CHANGE_DENIED', $2)
	`, actorID, string(detail)); err != nil {
		return fmt.Errorf("record denied role change: %w", err)
	}
	return nil
}

func (s *Store) ChangePassword(ctx context.Context, userID int64, passwordHash string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin password change: %w", err)
	}
	defer tx.Rollback(ctx)
	// The owner has now chosen their own password, so a one-time password no longer needs replacing.
	tag, err := tx.Exec(ctx, `
		UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1
	`, userID, passwordHash)
	if err != nil {
		return fmt.Errorf("update password: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	if _, err := tx.Exec(ctx, `
		UPDATE refresh_tokens SET revoked_at = now()
		WHERE user_id = $1 AND revoked_at IS NULL
	`, userID); err != nil {
		return fmt.Errorf("revoke refresh tokens after password change: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit password change: %w", err)
	}
	return nil
}

// EventPasswordReset is the audit event of a password reset by an administrator. Its detail names the
// target account, never a password.
const EventPasswordReset = "PASSWORD_RESET"

// ResetPassword replaces the password of an account with the hash of a one-time password, flags the
// account must_change_password, revokes all its refresh tokens and writes the audit row naming the
// administrator, all in one transaction.
func (s *Store) ResetPassword(ctx context.Context, actorID, userID int64, passwordHash string) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin password reset: %w", err)
	}
	defer tx.Rollback(ctx)
	user, err := scanUser(tx.QueryRow(ctx, `
		UPDATE users SET password_hash = $2, must_change_password = true WHERE id = $1
		RETURNING id, name, email, role, must_change_password, disabled_at IS NOT NULL
	`, userID, passwordHash))
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("update password for reset: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE refresh_tokens SET revoked_at = now()
		WHERE user_id = $1 AND revoked_at IS NULL
	`, userID); err != nil {
		return User{}, fmt.Errorf("revoke refresh tokens after password reset: %w", err)
	}
	detail, err := json.Marshal(struct {
		TargetUserID int64 `json:"target_user_id"`
	}{TargetUserID: userID})
	if err != nil {
		return User{}, fmt.Errorf("encode password reset audit detail: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (user_id, event_type, detail) VALUES ($1, $2, $3)
	`, actorID, EventPasswordReset, string(detail)); err != nil {
		return User{}, fmt.Errorf("record password reset: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit password reset: %w", err)
	}
	return user, nil
}

// SetRole gives the account userID the role role for the administrator actorID, revokes its refresh
// tokens and writes an audit row, all in one transaction.
//
// An active administrator cannot be demoted when no other active administrator is left
// (ErrLastAdmin), the same protection SetDisabled gives against disabling: either would leave nobody
// who can appoint or enable administrators again. An administrator may demote themselves while
// another active one remains. The active administrators are locked first, in the order SetDisabled
// uses, so two of them demoting each other at the same moment cannot both pass the check.
func (s *Store) SetRole(ctx context.Context, actorID, userID int64, role string) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin role change: %w", err)
	}
	defer tx.Rollback(ctx)

	otherAdmins, err := lockOtherActiveAdmins(ctx, tx, userID)
	if err != nil {
		return User{}, err
	}
	var oldRole string
	var disabled bool
	err = tx.QueryRow(ctx, `
		SELECT role, disabled_at IS NOT NULL FROM users WHERE id = $1 FOR UPDATE
	`, userID).Scan(&oldRole, &disabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("lock target user for role change: %w", err)
	}
	if oldRole == RoleAdmin && !disabled && role != RoleAdmin && otherAdmins == 0 {
		return User{}, ErrLastAdmin
	}
	user, err := scanUser(tx.QueryRow(ctx, `
		UPDATE users SET role = $2 WHERE id = $1 RETURNING id, name, email, role, must_change_password, disabled_at IS NOT NULL
	`, userID, role))
	if err != nil {
		return User{}, fmt.Errorf("update user role: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		UPDATE refresh_tokens SET revoked_at = now()
		WHERE user_id = $1 AND revoked_at IS NULL
	`, userID); err != nil {
		return User{}, fmt.Errorf("revoke refresh tokens after role change: %w", err)
	}
	detail, err := json.Marshal(struct {
		TargetUserID int64  `json:"target_user_id"`
		OldRole      string `json:"old_role"`
		NewRole      string `json:"new_role"`
	}{TargetUserID: userID, OldRole: oldRole, NewRole: role})
	if err != nil {
		return User{}, fmt.Errorf("encode role-change audit detail: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (user_id, event_type, detail)
		VALUES ($1, 'ROLE_CHANGED', $2)
	`, actorID, string(detail)); err != nil {
		return User{}, fmt.Errorf("record role change: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit role change: %w", err)
	}
	return user, nil
}

// lockOtherActiveAdmins locks every active administrator in id order and returns how many of them are
// not userID. Every change that could remove an administrator takes these locks first and in this
// order, so two of them acting on each other at the same moment wait for one another instead of both
// seeing the other as still there.
func lockOtherActiveAdmins(ctx context.Context, tx pgx.Tx, userID int64) (int, error) {
	rows, err := tx.Query(ctx, `
		SELECT id FROM users WHERE role = 'ADMIN' AND disabled_at IS NULL ORDER BY id FOR UPDATE
	`)
	if err != nil {
		return 0, fmt.Errorf("lock active administrators: %w", err)
	}
	defer rows.Close()
	others := 0
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return 0, fmt.Errorf("scan active administrator: %w", err)
		}
		if id != userID {
			others++
		}
	}
	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("read active administrators: %w", err)
	}
	return others, nil
}

// Events written when an administrator disables or enables an account.
const (
	EventUserDisabled = "USER_DISABLED"
	EventUserEnabled  = "USER_ENABLED"
)

// SetDisabled disables or enables an account for the administrator actorID. Disabling revokes every
// refresh token of the account, and both directions write an audit row naming the administrator, all
// in one transaction. Asking for the state the account is in already changes nothing and writes
// nothing.
//
// An administrator cannot disable themselves (ErrSelfDisable), and the last active administrator
// cannot be disabled (ErrLastAdmin): either would leave nobody who can enable accounts again. The
// active administrators are locked in id order first, so two administrators disabling each other at
// the same moment cannot both pass the check.
func (s *Store) SetDisabled(ctx context.Context, actorID, userID int64, disabled bool) (User, error) {
	if disabled && actorID == userID {
		return User{}, ErrSelfDisable
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, fmt.Errorf("begin account status change: %w", err)
	}
	defer tx.Rollback(ctx)

	otherAdmins, err := lockOtherActiveAdmins(ctx, tx, userID)
	if err != nil {
		return User{}, err
	}

	var role string
	var current bool
	err = tx.QueryRow(ctx, `
		SELECT role, disabled_at IS NOT NULL FROM users WHERE id = $1 FOR UPDATE
	`, userID).Scan(&role, &current)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("lock target user for status change: %w", err)
	}
	if disabled && !current && role == RoleAdmin && otherAdmins == 0 {
		return User{}, ErrLastAdmin
	}

	user, err := scanUser(tx.QueryRow(ctx, `
		UPDATE users
		SET disabled_at = CASE
			WHEN $2 THEN COALESCE(disabled_at, now())
			ELSE NULL
		END
		WHERE id = $1
		RETURNING id, name, email, role, must_change_password, disabled_at IS NOT NULL
	`, userID, disabled))
	if err != nil {
		return User{}, fmt.Errorf("update account status: %w", err)
	}
	if current == disabled {
		return user, nil // already in that state: nothing changed, nothing to log
	}
	if disabled {
		if _, err := tx.Exec(ctx, `
			UPDATE refresh_tokens SET revoked_at = now()
			WHERE user_id = $1 AND revoked_at IS NULL
		`, userID); err != nil {
			return User{}, fmt.Errorf("revoke refresh tokens after disabling: %w", err)
		}
	}
	event := EventUserEnabled
	if disabled {
		event = EventUserDisabled
	}
	detail, err := json.Marshal(struct {
		TargetUserID int64 `json:"target_user_id"`
	}{TargetUserID: userID})
	if err != nil {
		return User{}, fmt.Errorf("encode account status audit detail: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (user_id, event_type, detail) VALUES ($1, $2, $3)
	`, actorID, event, string(detail)); err != nil {
		return User{}, fmt.Errorf("record account status change: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, fmt.Errorf("commit account status change: %w", err)
	}
	return user, nil
}

// UserFilter narrows the user list. Query is a case-insensitive part of the name or the email; Role is
// one of the Role constants. The zero value keeps every user.
type UserFilter struct {
	Query string
	Role  string
}

// likePattern is a pattern that matches text containing s literally: the characters LIKE treats as
// wildcards (and the escape character) are escaped, so a search for "50%" or "a_b" finds those.
func likePattern(s string) string {
	escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
	return "%" + escaped + "%"
}

// ListUsers returns page (from 1) of the users that match filter, ordered by id.
func (s *Store) ListUsers(ctx context.Context, page, pageSize int, filter UserFilter) (UserPage, error) {
	offset := (page - 1) * pageSize
	pattern := ""
	if filter.Query != "" {
		pattern = likePattern(filter.Query)
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, name, email, role, must_change_password, disabled_at IS NOT NULL FROM users
		WHERE ($3 = '' OR name ILIKE $3 ESCAPE '\' OR email ILIKE $3 ESCAPE '\')
		  AND ($4 = '' OR role = $4)
		ORDER BY id LIMIT $1 OFFSET $2
	`, pageSize+1, offset, pattern, filter.Role)
	if err != nil {
		return UserPage{}, fmt.Errorf("list users: %w", err)
	}
	defer rows.Close()

	users := make([]User, 0, pageSize)
	hasNext := false
	for rows.Next() {
		user, err := scanUser(rows)
		if err != nil {
			return UserPage{}, fmt.Errorf("scan listed user: %w", err)
		}
		if len(users) == pageSize {
			hasNext = true
			break
		}
		users = append(users, user)
	}
	if err := rows.Err(); err != nil {
		return UserPage{}, fmt.Errorf("read listed users: %w", err)
	}
	return UserPage{Items: users, Page: page, PageSize: pageSize, HasNext: hasNext}, nil
}

func (s *Store) SubmissionOwner(ctx context.Context, submissionID int64) (int64, error) {
	var userID int64
	err := s.pool.QueryRow(ctx, `
		SELECT user_id FROM submissions WHERE id = $1
	`, submissionID).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("get submission owner: %w", err)
	}
	return userID, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanUser(row rowScanner) (User, error) {
	var user User
	err := row.Scan(&user.ID, &user.Name, &user.Email, &user.Role, &user.MustChangePassword, &user.Disabled)
	return user, err
}
