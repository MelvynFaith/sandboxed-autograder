package auth

import (
	"sync"
	"time"
)

const (
	// MaxLoginFailures is how many wrong passwords one client may send for one address within
	// LoginFailureWindow before further attempts are refused.
	MaxLoginFailures = 10

	// LoginFailureWindow is counted from the first wrong password.
	LoginFailureWindow = 15 * time.Minute

	// maxThrottleEntries bounds the memory a client can take by making up addresses.
	maxThrottleEntries = 50_000
)

// LoginThrottle slows down guessing a password online. It counts wrong passwords per client address and
// e-mail address together: a class behind one campus address does not lock itself out, and a stranger
// cannot lock somebody else's account from another address.
//
// The counts live in process memory, like the WebSocket tickets, so a restart clears them. It is safe
// for concurrent use.
type LoginThrottle struct {
	mu      sync.Mutex
	now     func() time.Time
	max     int
	entries map[throttleKey]throttleEntry
}

type throttleKey struct{ client, email string }

type throttleEntry struct {
	failures int
	resetAt  time.Time
}

// NewLoginThrottle returns an empty throttle.
func NewLoginThrottle() *LoginThrottle {
	return &LoginThrottle{now: time.Now, max: maxThrottleEntries, entries: make(map[throttleKey]throttleEntry)}
}

// Wait returns how long the client must wait before it may try the address again, 0 if it may now.
func (t *LoginThrottle) Wait(client, email string) time.Duration {
	t.mu.Lock()
	defer t.mu.Unlock()
	entry, ok := t.entries[throttleKey{client, email}]
	if !ok || entry.failures < MaxLoginFailures {
		return 0
	}
	return max(entry.resetAt.Sub(t.now()), 0)
}

// Fail records a wrong password.
func (t *LoginThrottle) Fail(client, email string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := t.now()
	key := throttleKey{client, email}
	entry, ok := t.entries[key]
	if !ok || !entry.resetAt.After(now) {
		if !ok && len(t.entries) >= t.max {
			t.makeRoomLocked(now)
		}
		entry = throttleEntry{resetAt: now.Add(LoginFailureWindow)}
	}
	entry.failures++
	t.entries[key] = entry
}

// Succeed forgets the wrong passwords of a client that then sent the right one.
func (t *LoginThrottle) Succeed(client, email string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.entries, throttleKey{client, email})
}

// makeRoomLocked drops the entries whose window is over. If every entry is still counting, it drops an
// arbitrary tenth, so that a flood costs neither unbounded memory nor a full scan per request.
func (t *LoginThrottle) makeRoomLocked(now time.Time) {
	for key, entry := range t.entries {
		if !entry.resetAt.After(now) {
			delete(t.entries, key)
		}
	}
	for key := range t.entries {
		if len(t.entries) <= t.max-t.max/10-1 {
			return
		}
		delete(t.entries, key)
	}
}
