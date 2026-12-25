package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/api"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/audit"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/auth"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/harness"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/health"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/progress"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/queue"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/sandbox"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/sdnotify"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/settings"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/store"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/stream"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/submissions"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/worker"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/migrations"
	"github.com/jackc/pgx/v5/pgxpool"
)

// shutdownTimeout bounds how long open HTTP requests may take to finish on shutdown.
const shutdownTimeout = 10 * time.Second

func main() {
	// One JSON object per line (NFR-09); the log package's output goes through the same handler.
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, nil)))
	var err error
	switch {
	case len(os.Args) == 1:
		err = run()
	case os.Args[1] == "seed-admin":
		err = seedAdmin(os.Args[2:], os.Getenv)
	case os.Args[1] == "reset-password":
		err = resetPassword(os.Args[2:], os.Getenv, os.Stdout)
	case os.Args[1] == "expire-code":
		err = expireCode(os.Args[2:], os.Getenv)
	default:
		err = fmt.Errorf("unknown command %q: run autograder without arguments to serve; %s; %s; %s",
			os.Args[1], seedAdminUsage, resetPasswordUsage, expireCodeUsage)
	}
	if err != nil {
		slog.Error(err.Error())
		os.Exit(1)
	}
}

func run() error {
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(cfg.codeDir, 0o700); err != nil {
		return fmt.Errorf("create CODE_DIR: %w", err)
	}
	tokens, err := auth.NewTokens([]byte(cfg.jwtSecret))
	if err != nil {
		return err
	}
	ticketStore, err := auth.NewTicketStore(auth.MaxTicketTTL)
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	version, err := migrations.Up(cfg.databaseURL)
	if err != nil {
		return err
	}
	slog.Info("database schema is up to date", "version", version)

	pool, err := pgxpool.New(ctx, cfg.databaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		return err
	}

	// grading is nil, and never ready, when the pool is off. So are the worker count and the queue
	// depth that /healthz and the admin queue panel report.
	var grading chan error
	pipeline := store.NewPipeline(pool)
	hub := progress.NewHub()
	checker := health.New(pool, nil, nil)
	jobs := queue.NewMemory()
	if cfg.workers > 0 {
		workers, err := newWorkers(cfg, pipeline, jobs, hub)
		if err != nil {
			return err
		}
		checker = health.New(pool, workers, jobs)
		grading = make(chan error, 1)
		go func() { grading <- workers.Run(ctx) }()
		slog.Info("grading worker pool started", "workers", cfg.workers)
	} else {
		slog.Warn("WORKERS=0: no submission will be graded by this process")
	}

	// /healthz is outside /api/v1 and unauthenticated (SRS 6.3.1); everything else is the API.
	mux := http.NewServeMux()
	mux.Handle("GET /healthz", checker)
	mux.Handle("GET /ws/v1/submissions/{id}", stream.New(ticketStore, pipeline, hub))
	mux.Handle("/", api.NewHandler(
		auth.NewStore(pool), tokens, ticketStore, courses.NewStore(pool),
		submissions.NewStore(pool), settings.NewStore(pool), audit.NewStore(pool), checker,
		jobs, cfg.codeDir, hub.Publish,
	))
	server := &http.Server{
		Addr:              cfg.httpAddr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	// Listen first and serve after, so that systemd is told "ready" only once connections are accepted.
	serverErrors := make(chan error, 1)
	if listener, err := net.Listen("tcp", cfg.httpAddr); err != nil {
		serverErrors <- err
	} else {
		log.Printf("scheduler API listening on %s", cfg.httpAddr)
		go func() { serverErrors <- server.Serve(listener) }()
		tellSystemd(sdnotify.Ready)
		// With WatchdogSec= in the unit, systemd restarts the backend when the heartbeat stops. It
		// only runs under systemd: outside it WATCHDOG_USEC is unset and no goroutine starts.
		if every := sdnotify.WatchdogInterval(os.Getenv, os.Getpid()); every > 0 {
			ticker := time.NewTicker(every)
			defer ticker.Stop()
			go runWatchdog(ctx, ticker.C, healthProbe(listener.Addr(), &http.Client{}), sdnotify.Notify)
			slog.Info("systemd watchdog armed", "heartbeat_every", every.String())
		}
	}

	// Whichever ends first takes the other down with it: a signal, a server that cannot listen, or a
	// pool that cannot read the database at start-up. Run only returns early in that last case.
	var errs []error
	select {
	case err := <-serverErrors:
		errs = append(errs, err)
	case err := <-grading:
		errs = append(errs, err)
		grading = nil
	case <-ctx.Done():
	}
	cancel()
	tellSystemd(sdnotify.Stopping)
	hub.Close() // WebSocket clients are told the server is going away; Shutdown does not see them
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer shutdownCancel()
	errs = append(errs, server.Shutdown(shutdownCtx))
	if grading != nil {
		// A job in progress is interrupted and left RUNNING for the next start-up.
		errs = append(errs, <-grading)
	}
	return errors.Join(errs...)
}

// newWorkers prepares the delegated cgroup and builds the worker pool that grades submissions through
// the Harness (SRS 3.3). The queue is the in-process one; Reconcile fills it from the database at
// start-up and every minute after.
func newWorkers(cfg config, pipeline *store.Pipeline, jobs *queue.Memory, hub *progress.Hub) (*worker.Pool, error) {
	cgroupRoot, err := sandbox.Delegate()
	if err != nil {
		return nil, err
	}
	slog.Info("delegated cgroup ready", "cgroup_root", cgroupRoot)
	runner := &harness.Runner{
		Command: cfg.harnessCommand,
		Env: []string{
			harness.EnvSandboxExec + "=" + cfg.sandboxExec,
			harness.EnvCgroupRoot + "=" + cgroupRoot,
		},
	}
	sweeper := sandbox.Sweeper{Binary: cfg.sandboxExec, CgroupRoot: cgroupRoot}
	return worker.New(worker.Config{
		Workers: cfg.workers,
		CodeDir: cfg.codeDir,
		Sweep:   sweeper.Sweep,
		Publish: hub.Publish,
	}, jobs, pipeline, runner)
}

// tellSystemd sends one notification. A failure is only logged: the backend works without it, and
// systemd is the one that acts on a missing READY or a missing heartbeat.
func tellSystemd(state string) {
	if err := sdnotify.Notify(state); err != nil {
		slog.Warn("cannot notify systemd", "state", state, "err", err)
	}
}
