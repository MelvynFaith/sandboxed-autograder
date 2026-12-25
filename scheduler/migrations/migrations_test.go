package migrations_test

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/golang-migrate/migrate/v4"
	_ "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/migrations"
)

// Most tests need a PostgreSQL server. Point AUTOGRADER_TEST_DATABASE_URL at an empty or throwaway
// database; each test creates its own schema inside it and drops the schema afterwards. CI sets the
// variable, and a missing value there is a failure rather than a skip.
const databaseURLEnv = "AUTOGRADER_TEST_DATABASE_URL"

// SQLSTATE codes the schema is expected to raise. Deleting a row that an ON DELETE RESTRICT key
// protects raises foreign_key_violation on PostgreSQL 16 and restrict_violation on 18, so that case
// accepts either.
const (
	notNullViolation    = "23502"
	foreignKeyViolation = "23503"
	uniqueViolation     = "23505"
	checkViolation      = "23514"
	restrictViolation   = "23001"
)

// matches reports whether got is the SQLSTATE the case wants.
func matches(got, want string) bool {
	return got == want || (want == restrictViolation && got == foreignKeyViolation)
}

// tables is every table created by the migrations, which the round trip counts.
const tables = 12

// newMigrator creates an empty schema for the test and returns a migrator and a connection that both
// use it.
func newMigrator(t *testing.T) (*migrate.Migrate, *pgx.Conn) {
	t.Helper()
	u, conn := newSchema(t)
	return migrator(t, u), conn
}

// migrator returns a golang-migrate instance for the database at u.
func migrator(t *testing.T, u *url.URL) *migrate.Migrate {
	t.Helper()
	src, err := iofs.New(migrations.FS, ".")
	if err != nil {
		t.Fatalf("open migrations: %v", err)
	}
	mu := *u
	mu.Scheme = "pgx5" // the scheme golang-migrate's pgx v5 driver registers
	m, err := migrate.NewWithSourceInstance("iofs", src, mu.String())
	if err != nil {
		t.Fatalf("new migrator: %v", err)
	}
	t.Cleanup(func() { _, _ = m.Close() })
	return m
}

// newSchema creates an empty schema for the test and returns a URL whose connections use it, and one
// such connection.
func newSchema(t *testing.T) (*url.URL, *pgx.Conn) {
	t.Helper()
	base := os.Getenv(databaseURLEnv)
	if base == "" {
		if os.Getenv("CI") != "" {
			t.Fatalf("%s must be set in CI", databaseURLEnv)
		}
		t.Skipf("%s is not set", databaseURLEnv)
	}

	ctx := context.Background()
	admin, err := pgx.Connect(ctx, base)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	schema := pgx.Identifier{fmt.Sprintf("migrations_test_%d_%d", os.Getpid(), time.Now().UnixNano())}
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema.Sanitize()); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() {
		_, _ = admin.Exec(ctx, "DROP SCHEMA "+schema.Sanitize()+" CASCADE")
		_ = admin.Close(ctx)
	})

	u, err := url.Parse(base)
	if err != nil {
		t.Fatalf("parse %s: %v", databaseURLEnv, err)
	}
	q := u.Query()
	q.Set("search_path", schema[0])
	u.RawQuery = q.Encode()

	conn, err := pgx.Connect(ctx, u.String())
	if err != nil {
		t.Fatalf("connect to schema: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close(ctx) })
	return u, conn
}

func count(t *testing.T, conn *pgx.Conn, query string) int {
	t.Helper()
	var n int
	if err := conn.QueryRow(context.Background(), query).Scan(&n); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return n
}

// objects counts what the migrations leave behind in the test schema, apart from golang-migrate's
// own bookkeeping table.
func objects(t *testing.T, conn *pgx.Conn) (tableCount, functionCount int) {
	t.Helper()
	tableCount = count(t, conn, `SELECT count(*) FROM information_schema.tables
		WHERE table_schema = current_schema() AND table_name <> 'schema_migrations'`)
	functionCount = count(t, conn, `SELECT count(*) FROM pg_proc
		WHERE pronamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())`)
	return tableCount, functionCount
}

func TestUpDownUp(t *testing.T) {
	m, conn := newMigrator(t)

	if err := m.Up(); err != nil {
		t.Fatalf("up: %v", err)
	}
	if tc, fc := objects(t, conn); tc != tables || fc != 1 {
		t.Fatalf("after up: %d tables, %d functions; want %d, 1", tc, fc, tables)
	}

	if err := m.Down(); err != nil {
		t.Fatalf("down: %v", err)
	}
	if tc, fc := objects(t, conn); tc != 0 || fc != 0 {
		t.Fatalf("after down: %d tables, %d functions left; want 0, 0", tc, fc)
	}

	if err := m.Up(); err != nil {
		t.Fatalf("second up: %v", err)
	}
}

// TestUp checks what the scheduler runs at start-up: Up brings an empty schema to the latest version,
// and running it again on the migrated schema changes nothing.
func TestUp(t *testing.T) {
	u, conn := newSchema(t)

	version, err := migrations.Up(u.String())
	if err != nil {
		t.Fatalf("up: %v", err)
	}
	if again, err := migrations.Up(u.String()); err != nil || again != version {
		t.Fatalf("second up: version %d, %v; want %d, nil", again, err, version)
	}
	if tc, _ := objects(t, conn); tc != tables {
		t.Fatalf("after up: %d tables; want %d", tc, tables)
	}

	m := migrator(t, u)
	if err := m.Up(); !errors.Is(err, migrate.ErrNoChange) {
		t.Fatalf("golang-migrate after Up: %v; want ErrNoChange", err)
	}
	if v, dirty, err := m.Version(); err != nil || dirty || v != version {
		t.Fatalf("golang-migrate version %d, dirty %t, %v; want %d", v, dirty, err, version)
	}
}

// TestUpRejectsOtherAddresses checks that an address that is not a postgres:// URL is refused before
// any connection is made, and that the error does not repeat the password.
func TestUpRejectsOtherAddresses(t *testing.T) {
	for _, addr := range []string{
		"host=localhost password=hunter2",
		"mysql://u:hunter2@localhost/db",
		"postgres://u:hunter2@localhost:bad port/db",
	} {
		_, err := migrations.Up(addr)
		if err == nil {
			t.Fatalf("Up(%q) succeeded", addr)
		}
		if strings.Contains(err.Error(), "hunter2") {
			t.Fatalf("Up(%q) error repeats the password: %v", addr, err)
		}
	}
}

// seed inserts one complete, valid graph. The constraint tests refer to its rows by id: a fresh
// schema numbers the first row of every table 1, and the student is user 2.
// submissionSeed inserts the one submission of seed. From migration 000012 on a submission names its
// language, so the insert depends on the version the schema is at.
func submissionSeed(t *testing.T, conn *pgx.Conn) string {
	t.Helper()
	var hasLanguage bool
	if err := conn.QueryRow(context.Background(), `
		SELECT EXISTS (SELECT 1 FROM information_schema.columns
			WHERE table_schema = current_schema() AND table_name = 'submissions' AND column_name = 'language')
	`).Scan(&hasLanguage); err != nil {
		t.Fatal(err)
	}
	if hasLanguage {
		return `INSERT INTO submissions (user_id, assignment_id, question_id, code_path, original_filename, size_bytes, language)
			VALUES (2, 1, 1, 'f0', 'main.py', 10, 'python')`
	}
	return `INSERT INTO submissions (user_id, assignment_id, question_id, code_path, original_filename, size_bytes)
			VALUES (2, 1, 1, 'f0', 'main.py', 10)`
}

func seed(t *testing.T, conn *pgx.Conn) {
	t.Helper()
	stmts := []string{
		`INSERT INTO users (name, email, password_hash, role) VALUES
			('Lecturer', 'lecturer@example.test', 'x', 'LECTURER'),
			('Student', 'student@example.test', 'x', 'STUDENT')`,
		`INSERT INTO courses (code, name, lecturer_id, term) VALUES ('C1', 'Course', 1, '2026-1')`,
		`INSERT INTO enrollments (course_id, user_id) VALUES (1, 2)`,
		`INSERT INTO assignments (course_id, title, deadline_at, late_until_at)
			VALUES (1, 'A1', now(), now() + interval '1 day')`,
		`INSERT INTO questions (assignment_id, position, title) VALUES (1, 1, 'Q1')`,
		`INSERT INTO resource_limits (question_id, cpu_time_ms, memory_mb, max_processes, timeout_s,
			max_output_bytes, tmpfs_size_mb) VALUES (1, 2000, 64, 5, 5, 1048576, 32)`,
		`INSERT INTO test_cases (question_id, external_id, input, expected_output, weight, match_mode)
			VALUES (1, 'tc_01', '', '', 20, 'EXACT')`,
		submissionSeed(t, conn),
		`INSERT INTO results (submission_id, testcase_id, status, exec_time_ms, memory_kb, memory_source, score)
			VALUES (1, 1, 'PASSED', 5, 1024, 'CGROUP_PEAK', 20)`,
		`INSERT INTO audit_logs (user_id, submission_id, event_type, syscall_nr) VALUES (2, 1, 'SANDBOX_VIOLATION', 41)`,
	}
	for _, s := range stmts {
		if _, err := conn.Exec(context.Background(), s); err != nil {
			t.Fatalf("seed: %v\n%s", err, s)
		}
	}
}

func TestConstraints(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Up(); err != nil {
		t.Fatalf("up: %v", err)
	}
	seed(t, conn)

	cases := []struct {
		name string
		sql  string
		code string
	}{
		{"email must be lower case",
			`INSERT INTO users (name, email, password_hash, role) VALUES ('n', 'A@example.test', 'x', 'STUDENT')`,
			checkViolation},
		{"email is unique",
			`INSERT INTO users (name, email, password_hash, role) VALUES ('n', 'student@example.test', 'x', 'STUDENT')`,
			uniqueViolation},
		{"role is one of the three",
			`INSERT INTO users (name, email, password_hash, role) VALUES ('n', 'b@example.test', 'x', 'OWNER')`,
			checkViolation},
		{"late period cannot end before the deadline",
			`INSERT INTO assignments (course_id, title, deadline_at, late_until_at)
				VALUES (1, 'A2', now(), now() - interval '1 day')`,
			checkViolation},
		{"output must fit twice into the tmpfs",
			`UPDATE resource_limits SET tmpfs_size_mb = 2, memory_mb = 64 WHERE question_id = 1`,
			checkViolation},
		{"tmpfs needs 16 MiB of headroom below memory",
			`UPDATE resource_limits SET memory_mb = 47 WHERE question_id = 1`,
			checkViolation},
		{"one resource limit per question",
			`INSERT INTO resource_limits (question_id, cpu_time_ms, memory_mb, max_processes, timeout_s,
				max_output_bytes, tmpfs_size_mb) VALUES (1, 2000, 64, 5, 5, 1048576, 32)`,
			uniqueViolation},
		{"external_id is unique per question",
			`INSERT INTO test_cases (question_id, external_id, input, expected_output, weight, match_mode)
				VALUES (1, 'tc_01', '', '', 10, 'EXACT')`,
			uniqueViolation},
		{"question positions start at 1",
			`INSERT INTO questions (assignment_id, position, title) VALUES (1, 0, 'Q0')`,
			checkViolation},
		{"one question per position",
			`INSERT INTO questions (assignment_id, position, title) VALUES (1, 1, 'Again')`,
			uniqueViolation},
		{"a test case with results cannot be deleted",
			`DELETE FROM test_cases WHERE id = 1`,
			restrictViolation},
		{"a course with assignments cannot be deleted",
			`DELETE FROM courses WHERE id = 1`,
			restrictViolation},
		{"a submission needs an existing user",
			`INSERT INTO submissions (user_id, assignment_id, question_id, code_path, original_filename, size_bytes, language)
				VALUES (999, 1, 1, 'f1', 'main.py', 10, 'python')`,
			foreignKeyViolation},
		{"submission status is one of the five",
			`UPDATE submissions SET status = 'DONE' WHERE id = 1`,
			checkViolation},
		{"total_score cannot exceed max_score",
			`UPDATE submissions SET total_score = 30, max_score = 20 WHERE id = 1`,
			checkViolation},
		{"total_score and max_score are set together",
			`UPDATE submissions SET total_score = 20 WHERE id = 1`,
			checkViolation},
		{"a question has known languages",
			`UPDATE questions SET languages = ARRAY['cobol'] WHERE id = 1`,
			checkViolation},
		{"a question allows at least one language",
			`UPDATE questions SET languages = '{}' WHERE id = 1`,
			checkViolation},
		{"a question's languages are not NULL",
			`UPDATE questions SET languages = NULL WHERE id = 1`,
			notNullViolation},
		{"code rules need python to be the only language",
			`UPDATE questions SET languages = ARRAY['python', 'javascript'], forbidden_constructs = ARRAY['for'] WHERE id = 1`,
			checkViolation},
		{"a submission has a known language",
			`UPDATE submissions SET language = 'cobol' WHERE id = 1`,
			checkViolation},
		{"a submission has a language",
			`UPDATE submissions SET language = NULL WHERE id = 1`,
			notNullViolation},
		{"a question cannot forbid an unknown construct",
			`UPDATE questions SET forbidden_constructs = ARRAY['for', 'goto'] WHERE id = 1`,
			checkViolation},
		{"a question forbids at most 20 names",
			`UPDATE questions SET forbidden_names = ARRAY(SELECT 'n' || g FROM generate_series(1, 21) g) WHERE id = 1`,
			checkViolation},
		{"the code rules are never NULL",
			`UPDATE questions SET forbidden_names = NULL WHERE id = 1`,
			notNullViolation},
		{"result status is one of the nine",
			`UPDATE results SET status = 'OK' WHERE id = 1`,
			checkViolation},
		{"memory_source is one of the three",
			`UPDATE results SET memory_source = 'GUESS' WHERE id = 1`,
			checkViolation},
		{"one result per submission and test case",
			`INSERT INTO results (submission_id, testcase_id, status, exec_time_ms, memory_kb, memory_source, score)
				VALUES (1, 1, 'FAILED', 5, 1024, 'CGROUP_PEAK', 0)`,
			uniqueViolation},
		{"an audit entry names its user",
			`INSERT INTO audit_logs (user_id, event_type) VALUES (NULL, 'SANDBOX_VIOLATION')`,
			notNullViolation},
		{"settings holds one row",
			`INSERT INTO settings (id) VALUES (2)`,
			checkViolation},
		{"the settings row exists once",
			`INSERT INTO settings (id) VALUES (1)`,
			uniqueViolation},
		{"a rate limit cannot be negative",
			`UPDATE settings SET min_submission_interval_s = -1`,
			checkViolation},
		{"a rate limit has an upper bound",
			`UPDATE settings SET max_submissions_per_assignment = 10001`,
			checkViolation},
		{"attempts cannot be negative",
			`UPDATE submissions SET attempts = -1 WHERE id = 1`,
			checkViolation},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := conn.Exec(context.Background(), tc.sql)
			var pgErr *pgconn.PgError
			if !errors.As(err, &pgErr) {
				t.Fatalf("got %v, want SQLSTATE %s", err, tc.code)
			}
			if !matches(pgErr.Code, tc.code) {
				t.Fatalf("got SQLSTATE %s (%s), want %s", pgErr.Code, pgErr.Message, tc.code)
			}
		})
	}
}

// TestCodeRulesDown checks that a result with the status RULE_VIOLATION is valid, and that going back
// before migration 000005 rewrites it as FAILED instead of failing on the narrower CHECK.
func TestCodeRulesDown(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()

	if _, err := conn.Exec(ctx, `UPDATE questions SET forbidden_constructs = ARRAY['for', 'while'],
		forbidden_names = ARRAY['sorted'] WHERE id = 1`); err != nil {
		t.Fatalf("set the code rules: %v", err)
	}
	if _, err := conn.Exec(ctx, `UPDATE results SET status = 'RULE_VIOLATION', score = 0 WHERE id = 1`); err != nil {
		t.Fatalf("RULE_VIOLATION is rejected: %v", err)
	}

	if err := m.Steps(-7); err != nil { // 000011, 000010, 000009, 000008, 000007, 000006, then 000005
		t.Fatalf("down seven steps: %v", err)
	}
	var status string
	if err := conn.QueryRow(ctx, `SELECT status FROM results WHERE id = 1`).Scan(&status); err != nil || status != "FAILED" {
		t.Fatalf("status after down: %q, %v; want FAILED", status, err)
	}
	if _, err := conn.Exec(ctx, `SELECT forbidden_names FROM assignments`); err == nil {
		t.Fatal("the code rule columns survive the down migration")
	}
}

// TestLanguageDown checks that going back before migration 000006 stops while an assignment is not Python,
// rather than deleting it or relabelling it, and works once only Python ones are left.
func TestLanguageDown(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()

	var lang string
	if err := conn.QueryRow(ctx, `SELECT language FROM questions WHERE id = 1`).Scan(&lang); err != nil || lang != "python" {
		t.Fatalf("default language = %q, %v; want python", lang, err)
	}
	if _, err := conn.Exec(ctx, `UPDATE questions SET language = 'javascript' WHERE id = 1`); err != nil {
		t.Fatalf("javascript is rejected: %v", err)
	}

	// golang-migrate reports the server's message as text, not as a *pgconn.PgError.
	if err := m.Steps(-5); err != nil { // 000011, 000010, 000009, 000008 and 000007 have nothing to refuse here
		t.Fatalf("down 000011 to 000007: %v", err)
	}
	err := m.Steps(-1)
	if err == nil || !strings.Contains(err.Error(), "assignment(s) are not Python") {
		t.Fatalf("down with a javascript assignment: %v, want the refusal", err)
	}
	var n int
	if err := conn.QueryRow(ctx, `SELECT count(*) FROM assignments WHERE language = 'javascript'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("the assignment must survive a refused down: %d, %v", n, err)
	}

	// golang-migrate marks the version dirty after a failed step; repair it the way an operator would.
	if v, dirty, err := m.Version(); err != nil || !dirty {
		t.Fatalf("version %d dirty %t, %v; want dirty", v, dirty, err)
	}
	if err := m.Force(6); err != nil {
		t.Fatalf("force: %v", err)
	}
	if _, err := conn.Exec(ctx, `UPDATE assignments SET language = 'python' WHERE id = 1`); err != nil {
		t.Fatalf("back to python: %v", err)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down once only Python is left: %v", err)
	}
	if _, err := conn.Exec(ctx, `SELECT language FROM assignments`); err == nil {
		t.Fatal("the language column survives the down migration")
	}
}

// TestTypeScriptDown checks that a result with the status COMPILE_ERROR is valid, that going back before
// migration 000007 stops while a TypeScript assignment exists, and that it then rewrites COMPILE_ERROR as FAILED.
func TestTypeScriptDown(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()

	if _, err := conn.Exec(ctx, `UPDATE questions SET language = 'typescript' WHERE id = 1`); err != nil {
		t.Fatalf("typescript is rejected: %v", err)
	}
	if _, err := conn.Exec(ctx, `UPDATE results SET status = 'COMPILE_ERROR', score = 0 WHERE id = 1`); err != nil {
		t.Fatalf("COMPILE_ERROR is rejected: %v", err)
	}

	if err := m.Steps(-4); err != nil { // 000011, 000010, 000009 and 000008 have nothing to refuse here
		t.Fatalf("down 000011 to 000008: %v", err)
	}
	err := m.Steps(-1)
	if err == nil || !strings.Contains(err.Error(), "assignment(s) are TypeScript") {
		t.Fatalf("down with a typescript assignment: %v, want the refusal", err)
	}
	var lang string
	if err := conn.QueryRow(ctx, `SELECT language FROM assignments WHERE id = 1`).Scan(&lang); err != nil || lang != "typescript" {
		t.Fatalf("the assignment must survive a refused down: %q, %v", lang, err)
	}

	if v, dirty, err := m.Version(); err != nil || !dirty {
		t.Fatalf("version %d dirty %t, %v; want dirty", v, dirty, err)
	}
	if err := m.Force(7); err != nil {
		t.Fatalf("force: %v", err)
	}
	if _, err := conn.Exec(ctx, `UPDATE assignments SET language = 'javascript' WHERE id = 1`); err != nil {
		t.Fatalf("back to javascript: %v", err)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down once no TypeScript is left: %v", err)
	}
	var status string
	if err := conn.QueryRow(ctx, `SELECT status FROM results WHERE id = 1`).Scan(&status); err != nil || status != "FAILED" {
		t.Fatalf("status after down: %q, %v; want FAILED", status, err)
	}
	if _, err := conn.Exec(ctx, `UPDATE assignments SET language = 'typescript' WHERE id = 1`); err == nil {
		t.Fatal("typescript is still accepted after the down migration")
	}
}

// TestAssignmentKind checks what migration 000010 allows, and that going back stops while an assignment is
// not graded (it would silently become graded) and works once none is.
func TestAssignmentKind(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()

	var kind string
	var attempts *int
	if err := conn.QueryRow(ctx, `SELECT kind, max_attempts FROM assignments WHERE id = 1`).Scan(&kind, &attempts); err != nil ||
		kind != "GRADED" || attempts != nil {
		t.Fatalf("existing assignment = %q, %v, %v; want GRADED without attempts", kind, attempts, err)
	}
	insert := func(kindValue, deadline, lateUntil, maxAttempts string) error {
		_, err := conn.Exec(ctx, `
			INSERT INTO assignments (course_id, title, kind, deadline_at, late_until_at, max_attempts)
			VALUES (1, 'x', $1, NULLIF($2, '')::timestamptz, NULLIF($3, '')::timestamptz, NULLIF($4, '')::integer)`,
			kindValue, deadline, lateUntil, maxAttempts)
		return err
	}
	const t0, t1 = "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z"
	for name, tc := range map[string]struct {
		kind, deadline, late, attempts string
		ok                             bool
	}{
		"graded with deadlines":           {"GRADED", t0, t1, "", true},
		"graded without a deadline":       {"GRADED", "", "", "", false},
		"practice without a deadline":     {"PRACTICE", "", "", "", true},
		"practice with deadlines":         {"PRACTICE", t0, t1, "", true},
		"practice with an attempt limit":  {"PRACTICE", "", "", "3", false},
		"pretest with a limit":            {"PRETEST", "", "", "2", true},
		"pretest without a limit":         {"PRETEST", "", "", "", false},
		"pretest with a limit of zero":    {"PRETEST", "", "", "0", false},
		"pretest over the limit maximum":  {"PRETEST", "", "", "1001", false},
		"graded with an attempt limit":    {"GRADED", t0, t1, "2", false},
		"only a deadline":                 {"PRACTICE", t0, "", "", false},
		"late period before the deadline": {"PRACTICE", t1, t0, "", false},
		"unknown kind":                    {"EXAM", t0, t1, "", false},
	} {
		if err := insert(tc.kind, tc.deadline, tc.late, tc.attempts); (err == nil) != tc.ok {
			t.Errorf("%s: error %v; want ok=%t", name, err, tc.ok)
		}
	}

	// Practice and pre-test rows exist now, so going back past 000010 is refused (000011 goes first).
	err := m.Steps(-2)
	if err == nil || !strings.Contains(err.Error(), "are not graded or have no deadline") {
		t.Fatalf("down with practice assignments: %v, want the refusal", err)
	}
	if v, dirty, err := m.Version(); err != nil || !dirty {
		t.Fatalf("version %d dirty %t, %v; want dirty", v, dirty, err)
	}
	if err := m.Force(10); err != nil {
		t.Fatalf("force: %v", err)
	}
	if _, err := conn.Exec(ctx, `DELETE FROM assignments WHERE kind <> 'GRADED' OR deadline_at IS NULL`); err != nil {
		t.Fatalf("remove the practice assignments: %v", err)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down once every assignment is graded: %v", err)
	}
	if _, err := conn.Exec(ctx, `SELECT kind FROM assignments`); err == nil {
		t.Fatal("the column survives the down migration")
	}
	if _, err := conn.Exec(ctx, `INSERT INTO assignments (course_id, title, deadline_at, late_until_at) VALUES (1, 'x', NULL, NULL)`); err == nil {
		t.Fatal("deadline_at accepts NULL again after the down migration")
	}
}

// TestUserDisabledDown checks that an account starts enabled, that going back before migration 000009
// stops while an account is disabled (dropping the column would enable it again), and works once none is.
func TestUserDisabledDown(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()

	var disabled bool
	if err := conn.QueryRow(ctx, `SELECT disabled_at IS NOT NULL FROM users WHERE id = 1`).Scan(&disabled); err != nil || disabled {
		t.Fatalf("default disabled = %t, %v; want an enabled account", disabled, err)
	}
	if _, err := conn.Exec(ctx, `UPDATE users SET disabled_at = now() WHERE id = 1`); err != nil {
		t.Fatalf("disable the account: %v", err)
	}

	if err := m.Steps(-2); err != nil { // 000011 and 000010 have nothing to refuse here
		t.Fatalf("down 000011 and 000010: %v", err)
	}
	err := m.Steps(-1)
	if err == nil || !strings.Contains(err.Error(), "are still disabled") {
		t.Fatalf("down with a disabled account: %v, want the refusal", err)
	}
	if v, dirty, err := m.Version(); err != nil || !dirty {
		t.Fatalf("version %d dirty %t, %v; want dirty", v, dirty, err)
	}
	if err := m.Force(9); err != nil {
		t.Fatalf("force: %v", err)
	}
	if _, err := conn.Exec(ctx, `UPDATE users SET disabled_at = NULL WHERE id = 1`); err != nil {
		t.Fatalf("enable the account: %v", err)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down once no account is disabled: %v", err)
	}
	if _, err := conn.Exec(ctx, `SELECT disabled_at FROM users`); err == nil {
		t.Fatal("the column survives the down migration")
	}
}

// TestMustChangePasswordDown checks that an account starts without the flag, that going back before
// migration 000008 stops while an account still has a one-time password, and works once none does.
func TestMustChangePasswordDown(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()

	var flag bool
	if err := conn.QueryRow(ctx, `SELECT must_change_password FROM users WHERE id = 1`).Scan(&flag); err != nil || flag {
		t.Fatalf("default must_change_password = %t, %v; want false", flag, err)
	}
	if _, err := conn.Exec(ctx, `UPDATE users SET must_change_password = NULL WHERE id = 1`); err == nil {
		t.Fatal("must_change_password accepts NULL")
	}
	if _, err := conn.Exec(ctx, `UPDATE users SET must_change_password = true WHERE id = 1`); err != nil {
		t.Fatalf("set the flag: %v", err)
	}

	if err := m.Steps(-3); err != nil { // 000011, 000010 and 000009 have nothing to refuse here
		t.Fatalf("down 000011 to 000009: %v", err)
	}
	err := m.Steps(-1)
	if err == nil || !strings.Contains(err.Error(), "still have a one-time password") {
		t.Fatalf("down with a flagged account: %v, want the refusal", err)
	}
	if v, dirty, err := m.Version(); err != nil || !dirty {
		t.Fatalf("version %d dirty %t, %v; want dirty", v, dirty, err)
	}
	if err := m.Force(8); err != nil {
		t.Fatalf("force: %v", err)
	}
	if _, err := conn.Exec(ctx, `UPDATE users SET must_change_password = false WHERE id = 1`); err != nil {
		t.Fatalf("clear the flag: %v", err)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down once no account is flagged: %v", err)
	}
	if _, err := conn.Exec(ctx, `SELECT must_change_password FROM users`); err == nil {
		t.Fatal("the column survives the down migration")
	}
}

func TestUpdatedAt(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Up(); err != nil {
		t.Fatalf("up: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()

	updatedAt := func() time.Time {
		var ts time.Time
		if err := conn.QueryRow(ctx, `SELECT updated_at FROM users WHERE id = 2`).Scan(&ts); err != nil {
			t.Fatalf("read updated_at: %v", err)
		}
		return ts
	}

	before := updatedAt()
	if _, err := conn.Exec(ctx, `UPDATE users SET name = name WHERE id = 2`); err != nil {
		t.Fatalf("no-op update: %v", err)
	}
	if got := updatedAt(); !got.Equal(before) {
		t.Errorf("a no-op update moved updated_at from %v to %v", before, got)
	}

	if _, err := conn.Exec(ctx, `UPDATE users SET name = 'Renamed' WHERE id = 2`); err != nil {
		t.Fatalf("update: %v", err)
	}
	if got := updatedAt(); !got.After(before) {
		t.Errorf("updated_at stayed at %v after a change", got)
	}
}

// TestQuestionsBackfill checks that migration 000011 makes every existing assignment its question 1: the
// title and description move over, a Python assignment keeps its code rules, a non-Python one loses them
// (the application never allowed them), and its resource limit, test cases and submissions point at it.
func TestQuestionsBackfill(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(10); err != nil {
		t.Fatalf("migrate to 000010: %v", err)
	}
	ctx := context.Background()
	for _, s := range []string{
		`INSERT INTO users (name, email, password_hash, role) VALUES
			('Lecturer', 'lecturer@example.test', 'x', 'LECTURER'), ('Student', 'student@example.test', 'x', 'STUDENT')`,
		`INSERT INTO courses (code, name, lecturer_id, term) VALUES ('C1', 'Course', 1, '2026-1')`,
		`INSERT INTO assignments (course_id, title, description, language, forbidden_names, deadline_at, late_until_at)
			VALUES (1, 'A1', 'Read the input.', 'javascript', ARRAY['sorted'], now(), now() + interval '1 day')`,
		`INSERT INTO assignments (course_id, title, language, forbidden_names, deadline_at, late_until_at)
			VALUES (1, 'A2', 'python', ARRAY['sorted'], now(), now() + interval '1 day')`,
		`INSERT INTO resource_limits (assignment_id, cpu_time_ms, memory_mb, max_processes, timeout_s,
			max_output_bytes, tmpfs_size_mb) VALUES (1, 2000, 64, 5, 5, 1048576, 32)`,
		`INSERT INTO test_cases (assignment_id, external_id, input, expected_output, weight, match_mode)
			VALUES (1, 'tc_01', '', '', 20, 'EXACT')`,
		`INSERT INTO submissions (user_id, assignment_id, code_path, original_filename, size_bytes)
			VALUES (2, 1, 'f0', 'main.js', 10)`,
	} {
		if _, err := conn.Exec(ctx, s); err != nil {
			t.Fatalf("seed at 000010: %v\n%s", err, s)
		}
	}

	if err := m.Migrate(11); err != nil {
		t.Fatalf("up to 000011: %v", err)
	}
	var title, description, language string
	var names []string
	if err := conn.QueryRow(ctx, `SELECT title, description, language, forbidden_names FROM questions
		WHERE assignment_id = 1 AND position = 1`).Scan(&title, &description, &language, &names); err != nil {
		t.Fatalf("question 1 of A1: %v", err)
	}
	if title != "A1" || description != "Read the input." || language != "javascript" || len(names) != 0 {
		t.Fatalf("question 1 of A1 = %q, %q, %q, %v; want its values without the non-Python rules", title, description, language, names)
	}
	if err := conn.QueryRow(ctx, `SELECT forbidden_names FROM questions WHERE assignment_id = 2 AND position = 1`).Scan(&names); err != nil || len(names) != 1 || names[0] != "sorted" {
		t.Fatalf("question 1 of A2 forbids %v, %v; want its Python rule", names, err)
	}
	for _, q := range []string{
		`SELECT count(*) FROM resource_limits WHERE question_id = 1`,
		`SELECT count(*) FROM test_cases WHERE question_id = 1`,
		`SELECT count(*) FROM submissions WHERE question_id = 1 AND assignment_id = 1`,
	} {
		if n := count(t, conn, q); n != 1 {
			t.Fatalf("%s = %d; want 1", q, n)
		}
	}
	if _, err := conn.Exec(ctx, `SELECT language FROM assignments`); err == nil {
		t.Fatal("the assignment still has a language column")
	}
}

// TestQuestionsDown checks that going back before 000011 stops while an assignment has more than one
// question, and works once each assignment has one.
func TestQuestionsDown(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()
	if _, err := conn.Exec(ctx, `INSERT INTO questions (assignment_id, position, title) VALUES (1, 2, 'Q2')`); err != nil {
		t.Fatalf("second question: %v", err)
	}

	err := m.Steps(-1)
	if err == nil || !strings.Contains(err.Error(), "have more than one question") {
		t.Fatalf("down with two questions: %v, want the refusal", err)
	}
	if v, dirty, err := m.Version(); err != nil || !dirty {
		t.Fatalf("version %d dirty %t, %v; want dirty", v, dirty, err)
	}
	if err := m.Force(11); err != nil {
		t.Fatalf("force: %v", err)
	}
	if _, err := conn.Exec(ctx, `DELETE FROM questions WHERE position = 2`); err != nil {
		t.Fatalf("remove the second question: %v", err)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down once each assignment has one question: %v", err)
	}
	var language string
	if err := conn.QueryRow(ctx, `SELECT language FROM assignments WHERE id = 1`).Scan(&language); err != nil || language != "python" {
		t.Fatalf("the language is folded back: %q, %v; want python", language, err)
	}
}

// TestQuestionLanguagesBackfill checks that migration 000012 turns each question's language into a list of
// one and gives each submission the language of its question.
func TestQuestionLanguagesBackfill(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(11); err != nil {
		t.Fatalf("migrate to 000011: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()
	if _, err := conn.Exec(ctx, `UPDATE questions SET language = 'javascript' WHERE id = 1`); err != nil {
		t.Fatalf("javascript question: %v", err)
	}

	if err := m.Up(); err != nil {
		t.Fatalf("up to 000012: %v", err)
	}
	var languages []string
	if err := conn.QueryRow(ctx, `SELECT languages FROM questions WHERE id = 1`).Scan(&languages); err != nil ||
		len(languages) != 1 || languages[0] != "javascript" {
		t.Fatalf("languages of question 1 = %v, %v; want [javascript]", languages, err)
	}
	var lang string
	if err := conn.QueryRow(ctx, `SELECT language FROM submissions WHERE id = 1`).Scan(&lang); err != nil || lang != "javascript" {
		t.Fatalf("language of submission 1 = %q, %v; want javascript", lang, err)
	}
}

// TestQuestionLanguagesDown checks that going back before 000012 stops while a question allows more than
// one language, and works once each question allows one.
func TestQuestionLanguagesDown(t *testing.T) {
	m, conn := newMigrator(t)
	if err := m.Migrate(12); err != nil {
		t.Fatalf("migrate to 000012: %v", err)
	}
	seed(t, conn)
	ctx := context.Background()
	if _, err := conn.Exec(ctx, `UPDATE questions SET languages = ARRAY['python', 'javascript'] WHERE id = 1`); err != nil {
		t.Fatalf("two languages: %v", err)
	}

	err := m.Steps(-1)
	if err == nil || !strings.Contains(err.Error(), "allow more than one language") {
		t.Fatalf("down with two languages: %v, want the refusal", err)
	}
	if v, dirty, err := m.Version(); err != nil || !dirty {
		t.Fatalf("version %d dirty %t, %v; want dirty", v, dirty, err)
	}
	if err := m.Force(12); err != nil {
		t.Fatalf("force: %v", err)
	}
	if _, err := conn.Exec(ctx, `UPDATE questions SET languages = ARRAY['python'] WHERE id = 1`); err != nil {
		t.Fatalf("one language: %v", err)
	}
	if err := m.Steps(-1); err != nil {
		t.Fatalf("down once each question allows one language: %v", err)
	}
	var lang string
	if err := conn.QueryRow(ctx, `SELECT language FROM questions WHERE id = 1`).Scan(&lang); err != nil || lang != "python" {
		t.Fatalf("the language is folded back: %q, %v; want python", lang, err)
	}
	if _, err := conn.Exec(ctx, `SELECT language FROM submissions`); err == nil {
		t.Fatal("the submission language column survives the down migration")
	}
	if _, err := conn.Exec(ctx, `SELECT languages FROM questions`); err == nil {
		t.Fatal("the languages column survives the down migration")
	}
}
