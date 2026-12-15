package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/migrations"
)

const resetPasswordUsage = "usage: autograder reset-password --email EMAIL " +
	"(with DATABASE_URL in the environment)"

// resetPassword implements `autograder reset-password`, the way back in when nobody can log in as an
// administrator. The admin page cannot do it: an administrator cannot reset their own password there,
// and `seed-admin` refuses once an administrator exists. Like those commands it needs the database
// address in the environment, so it runs on the server as the service user.
//
// It gives the account a random one-time password, prints it once on stdout, and the owner must
// replace it at the next login. Every refresh token of the account is revoked, so a session that
// someone else may hold ends. Nothing is chosen on the command line, so no password reaches the
// shell history or the process list. The audit log records PASSWORD_RESET with the account as both
// actor and target, which is how a reset from this command differs from one made on the admin page:
// the page refuses to reset the signed-in administrator's own account.
func resetPassword(args []string, getenv func(string) string, stdout io.Writer) error {
	fs := flag.NewFlagSet("reset-password", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	email := fs.String("email", "", "e-mail address of the account")
	if err := fs.Parse(args); err != nil || fs.NArg() != 0 || strings.TrimSpace(*email) == "" {
		return errors.New(resetPasswordUsage)
	}
	databaseURL := getenv("DATABASE_URL")
	if databaseURL == "" {
		return errors.New(resetPasswordUsage)
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if _, err := migrations.Up(databaseURL); err != nil {
		return err
	}
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	return recoverPassword(ctx, pool, *email, stdout)
}

// recoverPassword does the work of resetPassword on an open pool: it finds the account, replaces its
// password with a new one-time password and prints that password to stdout.
func recoverPassword(ctx context.Context, pool *pgxpool.Pool, email string, stdout io.Writer) error {
	email = strings.ToLower(strings.TrimSpace(email))
	store := auth.NewStore(pool)
	user, _, err := store.UserByEmail(ctx, email)
	if errors.Is(err, auth.ErrInvalidLogin) {
		return fmt.Errorf("no account uses the e-mail address %q", email)
	}
	if err != nil {
		return err
	}
	password, err := auth.NewOneTimePassword()
	if err != nil {
		return err
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	if _, err := store.ResetPassword(ctx, user.ID, user.ID, hash); err != nil {
		return err
	}
	slog.Info("password reset", "user", user.ID, "email", email, "role", user.Role)
	_, err = fmt.Fprintf(stdout, "One-time password for %s: %s\n"+
		"It is shown once. The account must choose its own password at the next login.\n", email, password)
	return err
}
