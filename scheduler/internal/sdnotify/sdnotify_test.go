package sdnotify

import (
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"testing"
	"time"
)

// listen opens a datagram socket the way systemd does and returns it with its NOTIFY_SOCKET value.
func listen(t *testing.T, name string) (*net.UnixConn, string) {
	t.Helper()
	conn, err := net.ListenUnixgram("unixgram", &net.UnixAddr{Name: name, Net: "unixgram"})
	if err != nil {
		t.Skipf("no Unix datagram sockets here: %v", err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn, name
}

// receive returns the one datagram that arrives within a second.
func receive(t *testing.T, conn *net.UnixConn) string {
	t.Helper()
	buf := make([]byte, 128)
	if err := conn.SetReadDeadline(time.Now().Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	n, err := conn.Read(buf)
	if err != nil {
		t.Fatalf("no datagram: %v", err)
	}
	return string(buf[:n])
}

func TestNotifySendsTheStateToTheSocketNamedInTheEnvironment(t *testing.T) {
	conn, name := listen(t, filepath.Join(t.TempDir(), "notify"))
	t.Setenv("NOTIFY_SOCKET", name)

	for _, state := range []string{Ready, Watchdog, Stopping} {
		if err := Notify(state); err != nil {
			t.Fatalf("Notify(%q): %v", state, err)
		}
		if got := receive(t, conn); got != state {
			t.Errorf("datagram = %q, want %q", got, state)
		}
	}
}

func TestNotifyUnderAnAbstractSocketName(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("abstract sockets are a Linux feature")
	}
	// systemd normally names a path, but a user manager or a container can name "@something".
	conn, name := listen(t, "@sdnotify-test-"+strconv.Itoa(os.Getpid()))
	if err := notify(name, Ready); err != nil {
		t.Fatal(err)
	}
	if got := receive(t, conn); got != Ready {
		t.Errorf("datagram = %q, want %q", got, Ready)
	}
}

func TestNotifyDoesNothingOutsideSystemd(t *testing.T) {
	t.Setenv("NOTIFY_SOCKET", "")
	if err := Notify(Ready); err != nil {
		t.Errorf("Notify without NOTIFY_SOCKET: %v, want nil", err)
	}
}

func TestNotifyReportsASocketThatIsNotThere(t *testing.T) {
	if err := notify(filepath.Join(t.TempDir(), "absent"), Ready); err == nil {
		t.Error("notify to a missing socket returned nil")
	}
}

func TestWatchdogIntervalIsHalfOfTheDeadline(t *testing.T) {
	const pid = 4242
	tests := []struct {
		name string
		env  map[string]string
		want time.Duration
	}{
		{"not under a watchdog", nil, 0},
		{"30 s deadline", map[string]string{"WATCHDOG_USEC": "30000000"}, 15 * time.Second},
		{"deadline for this process", map[string]string{"WATCHDOG_USEC": "30000000", "WATCHDOG_PID": "4242"}, 15 * time.Second},
		{"deadline for another process", map[string]string{"WATCHDOG_USEC": "30000000", "WATCHDOG_PID": "1"}, 0},
		{"pid that is not a number", map[string]string{"WATCHDOG_USEC": "30000000", "WATCHDOG_PID": "x"}, 0},
		{"zero", map[string]string{"WATCHDOG_USEC": "0"}, 0},
		{"negative", map[string]string{"WATCHDOG_USEC": "-5"}, 0},
		{"not a number", map[string]string{"WATCHDOG_USEC": "soon"}, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := WatchdogInterval(func(k string) string { return tt.env[k] }, pid)
			if got != tt.want {
				t.Errorf("WatchdogInterval = %v, want %v", got, tt.want)
			}
		})
	}
}
