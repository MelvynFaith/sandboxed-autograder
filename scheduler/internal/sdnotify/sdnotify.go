// Package sdnotify tells systemd how the process is doing, over the notification socket of
// sd_notify(3): READY=1 once the service can take requests, WATCHDOG=1 as the heartbeat that
// WatchdogSec= waits for, and STOPPING=1 when it begins to shut down. systemd names the socket in
// NOTIFY_SOCKET and the heartbeat deadline in WATCHDOG_USEC. Outside systemd, in development and in
// tests, neither is set and every function here does nothing.
//
// The protocol is one datagram of KEY=VALUE lines to a Unix socket, so there is no dependency to
// add. The unit must say Type=notify (or NotifyAccess=main with WatchdogSec=) for systemd to read it.
package sdnotify

import (
	"net"
	"os"
	"strconv"
	"time"
)

// Messages systemd understands (sd_notify(3)).
const (
	Ready    = "READY=1"
	Stopping = "STOPPING=1"
	Watchdog = "WATCHDOG=1"
)

// Notify sends state to the socket in NOTIFY_SOCKET. It returns nil without sending when the variable
// is unset, that is when systemd is not supervising this process.
func Notify(state string) error {
	return notify(os.Getenv("NOTIFY_SOCKET"), state)
}

func notify(socket, state string) error {
	if socket == "" {
		return nil
	}
	// A leading "@" names an abstract socket, which net's Unix addresses understand on Linux.
	conn, err := net.DialUnix("unixgram", nil, &net.UnixAddr{Name: socket, Net: "unixgram"})
	if err != nil {
		return err
	}
	defer conn.Close()
	_, err = conn.Write([]byte(state))
	return err
}

// WatchdogInterval returns how often to send Watchdog: half of the deadline systemd set in
// WatchdogSec=, as sd_watchdog_enabled(3) advises, so that one missed beat is not yet a restart. It
// returns 0 when no watchdog is armed for this process: WATCHDOG_USEC unset or not a positive
// number, or WATCHDOG_PID naming another process.
func WatchdogInterval(getenv func(string) string, pid int) time.Duration {
	if p := getenv("WATCHDOG_PID"); p != "" {
		if n, err := strconv.Atoi(p); err != nil || n != pid {
			return 0
		}
	}
	usec, err := strconv.ParseInt(getenv("WATCHDOG_USEC"), 10, 64)
	if err != nil || usec <= 0 {
		return 0
	}
	return time.Duration(usec) * time.Microsecond / 2
}
