package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/health"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/sdnotify"
)

// healthServer answers /healthz with status and the report, like the real endpoint does.
func healthServer(t *testing.T, status int, rep health.Report) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" {
			http.NotFound(w, r)
			return
		}
		w.WriteHeader(status)
		json.NewEncoder(w).Encode(rep)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestHealthProbe(t *testing.T) {
	workers := func(alive, configured int) health.WorkerCount {
		return health.WorkerCount{Alive: alive, Configured: configured}
	}
	tests := []struct {
		name    string
		status  int
		rep     health.Report
		wantErr string // "" means the probe passes
	}{
		{"healthy", 200, health.Report{Status: "ok", Database: "ok", Workers: workers(4, 4)}, ""},
		{"no grading in this process", 200, health.Report{Status: "ok", Database: "ok"}, ""},
		// The one 503 on which the watchdog stays quiet: restarting the backend does not bring
		// PostgreSQL back, and it would interrupt the submissions in progress.
		{"database down, workers all alive", 503, health.Report{Status: "unhealthy", Database: "unreachable", Workers: workers(4, 4)}, ""},
		{"workers lost", 503, health.Report{Status: "unhealthy", Database: "ok", Workers: workers(3, 4)}, "3 of 4"},
		{"workers lost and database down", 503, health.Report{Status: "unhealthy", Database: "unreachable", Workers: workers(0, 4)}, "0 of 4"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := healthServer(t, tt.status, tt.rep)
			err := healthProbe(srv.Listener.Addr(), srv.Client())(context.Background())
			switch {
			case tt.wantErr == "" && err != nil:
				t.Errorf("probe failed: %v", err)
			case tt.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tt.wantErr)):
				t.Errorf("probe error = %v, want one containing %q", err, tt.wantErr)
			}
		})
	}
}

func TestHealthProbeFailsWhenTheServerDoesNotAnswerAsAReport(t *testing.T) {
	notJSON := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
		w.Write([]byte("<html>not a report</html>"))
	}))
	defer notJSON.Close()
	if err := healthProbe(notJSON.Listener.Addr(), notJSON.Client())(context.Background()); err == nil {
		t.Error("probe passed on a body that is not a report")
	}

	closed := httptest.NewServer(http.NotFoundHandler())
	addr := closed.Listener.Addr()
	closed.Close()
	if err := healthProbe(addr, &http.Client{})(context.Background()); err == nil {
		t.Error("probe passed with nothing listening")
	}
}

func TestHealthProbeFailsOnAServerThatHangs(t *testing.T) {
	release := make(chan struct{})
	hung := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { <-release }))
	defer hung.Close()
	defer close(release) // runs before hung.Close, which waits for the handler

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	start := time.Now()
	if err := healthProbe(hung.Listener.Addr(), hung.Client())(ctx); err == nil {
		t.Error("probe passed on a server that never answers")
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Errorf("probe took %v, want it to give up with its context", took)
	}
}

func TestLoopbackIfUnspecified(t *testing.T) {
	tests := []struct {
		addr net.Addr
		want string
	}{
		{&net.TCPAddr{IP: net.IPv4zero, Port: 8080}, "127.0.0.1:8080"},
		{&net.TCPAddr{IP: net.IPv6unspecified, Port: 8080}, "127.0.0.1:8080"},
		{&net.TCPAddr{Port: 8080}, "127.0.0.1:8080"},
		{&net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 9}, "127.0.0.1:9"},
		{&net.TCPAddr{IP: net.IPv6loopback, Port: 80}, "[::1]:80"},
	}
	for _, tt := range tests {
		if got := loopbackIfUnspecified(tt.addr); got != tt.want {
			t.Errorf("loopbackIfUnspecified(%v) = %q, want %q", tt.addr, got, tt.want)
		}
	}
}

// heartbeats runs runWatchdog for one tick per entry of probeResults (the probe returns them in
// order) and returns how many heartbeats it tried to send. runWatchdog takes a tick only when it is
// back at its select, so once the last send has returned, the earlier ticks are fully handled; the
// last one is handled before the loop sees the cancellation, because probe and notify ignore it.
func heartbeats(t *testing.T, probeResults []error, notifyErr error) int {
	t.Helper()
	probes, sent := 0, 0
	probe := func(context.Context) error {
		err := probeResults[probes]
		probes++
		return err
	}
	notify := func(state string) error {
		if state != sdnotify.Watchdog {
			t.Errorf("notified %q, want only %q", state, sdnotify.Watchdog)
		}
		sent++
		return notifyErr
	}

	tick := make(chan time.Time)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		runWatchdog(ctx, tick, probe, notify)
		close(done)
	}()
	for range probeResults {
		tick <- time.Time{}
	}
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("runWatchdog did not return after its context was cancelled")
	}
	// done is closed after the goroutine's last write, so these reads are ordered after it.
	if probes != len(probeResults) {
		t.Fatalf("probed %d times, want once per tick (%d)", probes, len(probeResults))
	}
	return sent
}

func TestWatchdogSendsOneHeartbeatPerPassingProbe(t *testing.T) {
	if got := heartbeats(t, []error{nil, nil, nil}, nil); got != 3 {
		t.Errorf("heartbeats = %d, want 3", got)
	}
}

func TestWatchdogStaysSilentWhileTheProbeFailsAndResumesAfter(t *testing.T) {
	fail := errors.New("down")
	// ok, fail, fail, ok: two heartbeats. A failure is not a heartbeat, and the loop goes on.
	if got := heartbeats(t, []error{nil, fail, fail, nil}, nil); got != 2 {
		t.Errorf("heartbeats = %d, want 2", got)
	}
	if got := heartbeats(t, []error{fail, fail}, nil); got != 0 {
		t.Errorf("heartbeats = %d, want none while the probe fails", got)
	}
}

func TestWatchdogKeepsGoingWhenTheHeartbeatCannotBeSent(t *testing.T) {
	if got := heartbeats(t, []error{nil, nil}, errors.New("no socket")); got != 2 {
		t.Errorf("heartbeats attempted = %d, want 2", got)
	}
}

func TestWatchdogStopsWithoutATick(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		runWatchdog(ctx, make(chan time.Time),
			func(context.Context) error { t.Error("probed without a tick"); return nil },
			func(string) error { t.Error("notified without a tick"); return nil })
		close(done)
	}()
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("runWatchdog did not return after its context was cancelled")
	}
}
