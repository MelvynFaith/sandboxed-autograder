package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/health"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/sdnotify"
)

// probeTimeout bounds one self-check. /healthz may itself wait pingTimeout (2 s) for the database, so
// this leaves room for that and still ends well before the next beat (WatchdogSec/2 = 15 s in the unit).
const probeTimeout = 5 * time.Second

// healthProbe returns a check that asks this process's own /healthz, through the listener, whether it
// can still serve and still has all its grading workers. A hung HTTP server, a deadlocked handler and
// a worker pool that has lost workers all fail it, and none of them is noticed by Restart=on-failure,
// because the process does not exit.
//
// A database that does not answer is deliberately not a failure: restarting the backend does not bring
// PostgreSQL back, and it would interrupt the submissions in progress for nothing. /healthz reports
// that case with a 503 and "database":"unreachable" (NFR-09), for Nginx and for people to see.
func healthProbe(addr net.Addr, client *http.Client) func(context.Context) error {
	url := "http://" + loopbackIfUnspecified(addr) + "/healthz"
	return func(ctx context.Context) error {
		ctx, cancel := context.WithTimeout(ctx, probeTimeout)
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			return err
		}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		var rep health.Report
		if err := json.NewDecoder(resp.Body).Decode(&rep); err != nil {
			return fmt.Errorf("/healthz answered %d with a body that is not a report: %w", resp.StatusCode, err)
		}
		if rep.Workers.Alive < rep.Workers.Configured {
			return fmt.Errorf("%d of %d grading workers are alive", rep.Workers.Alive, rep.Workers.Configured)
		}
		return nil
	}
}

// loopbackIfUnspecified is the host:port to dial for a listener on addr: the address itself, or the
// loopback address of the same port when the listener accepts on every interface.
func loopbackIfUnspecified(addr net.Addr) string {
	tcp, ok := addr.(*net.TCPAddr)
	if !ok {
		return addr.String()
	}
	if tcp.IP == nil || tcp.IP.IsUnspecified() {
		return net.JoinHostPort("127.0.0.1", fmt.Sprint(tcp.Port))
	}
	return tcp.String()
}

// runWatchdog sends the heartbeat to systemd on every tick for as long as probe passes, and stays
// silent when it fails. systemd restarts the unit when WatchdogSec passes without a heartbeat, so a
// single failed probe is survived (two beats fit in one deadline) and a lasting one is not.
func runWatchdog(ctx context.Context, tick <-chan time.Time, probe func(context.Context) error, notify func(string) error) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick:
		}
		if err := probe(ctx); err != nil {
			if ctx.Err() == nil {
				slog.Warn("watchdog: health probe failed, no heartbeat sent", "err", err)
			}
			continue
		}
		if err := notify(sdnotify.Watchdog); err != nil {
			slog.Warn("watchdog: cannot reach the systemd notification socket", "err", err)
		}
	}
}
