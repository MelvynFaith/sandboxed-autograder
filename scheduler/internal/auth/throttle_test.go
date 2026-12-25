package auth

import (
	"fmt"
	"testing"
	"time"
)

func newTestThrottle() (*LoginThrottle, *time.Time) {
	clock := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	throttle := NewLoginThrottle()
	throttle.now = func() time.Time { return clock }
	return throttle, &clock
}

func TestLoginThrottleRefusesAfterTooManyFailures(t *testing.T) {
	throttle, clock := newTestThrottle()
	for range MaxLoginFailures {
		if wait := throttle.Wait("10.0.0.1", "a@example.test"); wait != 0 {
			t.Fatalf("wait before the limit = %v; want 0", wait)
		}
		throttle.Fail("10.0.0.1", "a@example.test")
	}
	if wait := throttle.Wait("10.0.0.1", "a@example.test"); wait != LoginFailureWindow {
		t.Fatalf("wait at the limit = %v; want %v", wait, LoginFailureWindow)
	}
	// Neither another account from the same address nor the same account from another address waits.
	if wait := throttle.Wait("10.0.0.1", "b@example.test"); wait != 0 {
		t.Errorf("another account waits %v", wait)
	}
	if wait := throttle.Wait("10.0.0.2", "a@example.test"); wait != 0 {
		t.Errorf("another client waits %v", wait)
	}

	*clock = clock.Add(LoginFailureWindow)
	if wait := throttle.Wait("10.0.0.1", "a@example.test"); wait != 0 {
		t.Fatalf("wait after the window = %v; want 0", wait)
	}
	throttle.Fail("10.0.0.1", "a@example.test")
	if wait := throttle.Wait("10.0.0.1", "a@example.test"); wait != 0 {
		t.Fatalf("a new window starts at %v; want a fresh count", wait)
	}
}

func TestLoginThrottleForgetsAfterSuccess(t *testing.T) {
	throttle, _ := newTestThrottle()
	for range MaxLoginFailures - 1 {
		throttle.Fail("10.0.0.1", "a@example.test")
	}
	throttle.Succeed("10.0.0.1", "a@example.test")
	throttle.Fail("10.0.0.1", "a@example.test")
	if wait := throttle.Wait("10.0.0.1", "a@example.test"); wait != 0 {
		t.Fatalf("wait = %v; want the count to start again after a success", wait)
	}
}

func TestLoginThrottleBoundsItsMemory(t *testing.T) {
	throttle, clock := newTestThrottle()
	throttle.max = 100
	for i := range 1000 {
		throttle.Fail("10.0.0.1", fmt.Sprintf("%d@example.test", i))
		if len(throttle.entries) > throttle.max {
			t.Fatalf("%d entries; want at most %d", len(throttle.entries), throttle.max)
		}
	}
	*clock = clock.Add(LoginFailureWindow)
	for i := range 100 {
		throttle.Fail("10.0.0.2", fmt.Sprintf("%d@example.test", i))
	}
	if _, kept := throttle.entries[throttleKey{"10.0.0.2", "0@example.test"}]; !kept {
		t.Error("a counting entry was dropped although expired ones could go")
	}
}
