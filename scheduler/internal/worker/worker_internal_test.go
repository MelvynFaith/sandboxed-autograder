package worker

import (
	"testing"
	"time"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/harness"
)

func TestBackstop(t *testing.T) {
	p := &Pool{cfg: Config{TestOverhead: 2 * time.Second, Margin: 30 * time.Second, Lease: 30 * time.Minute}}
	def := func(tests, timeoutS int) *harness.Definition {
		return &harness.Definition{
			ResourceLimit: harness.ResourceLimit{TimeoutS: timeoutS},
			TestCases:     make([]harness.TestCase, tests),
		}
	}
	typescript := def(5, 5)
	typescript.Language = "typescript"
	tests := []struct {
		name string
		def  *harness.Definition
		want time.Duration
	}{
		{"every test may use its timeout and the overhead", def(5, 5), 5*(5+2)*time.Second + 30*time.Second},
		{"no test cases leaves the margin", def(0, 5), 30 * time.Second},
		{"a compiled language gets time to compile", typescript, 5*(5+2)*time.Second + 30*time.Second + 35*time.Second},
		{"never more than half the lease", def(1000, 10), 15 * time.Minute},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := p.backstop(tc.def); got != tc.want {
				t.Fatalf("backstop = %v, want %v", got, tc.want)
			}
		})
	}
}

// The largest question a lecturer can make must fit the deadline with the default settings, compile
// phase included: otherwise a slow program ends FAILED and not TIMEOUT.
func TestBackstopHoldsTheLargestQuestion(t *testing.T) {
	p := &Pool{cfg: Config{TestOverhead: DefaultTestOverhead, Margin: DefaultMargin, Lease: DefaultLease}}
	for _, timeoutS := range []int{1, 5, 10, 60, 833} {
		tests := courses.MaxTestCases(timeoutS)
		if tests < 1 {
			t.Fatalf("no test case of %d s is allowed", timeoutS)
		}
		def := &harness.Definition{
			Language: "typescript", ResourceLimit: harness.ResourceLimit{TimeoutS: timeoutS},
			TestCases: make([]harness.TestCase, tests),
		}
		want := time.Duration(tests)*(time.Duration(timeoutS)*time.Second+DefaultTestOverhead) + DefaultMargin + compileAllowance
		if got := p.backstop(def); got != want {
			t.Errorf("%d tests of %d s: backstop = %v; want the uncapped %v", tests, timeoutS, got, want)
		}
	}
}
