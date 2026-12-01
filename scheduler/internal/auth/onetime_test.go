package auth

import (
	"regexp"
	"strings"
	"testing"
)

func TestOneTimePasswordShapeAndAlphabet(t *testing.T) {
	shape := regexp.MustCompile(`^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$`)
	for i := 0; i < 200; i++ {
		password, err := NewOneTimePassword()
		if err != nil {
			t.Fatal(err)
		}
		if !shape.MatchString(password) {
			t.Fatalf("password %q does not match the documented shape", password)
		}
		if strings.ContainsAny(password, "IO01") {
			t.Fatalf("password %q has a look-alike symbol", password)
		}
	}
}

func TestOneTimePasswordsDiffer(t *testing.T) {
	seen := make(map[string]struct{})
	for i := 0; i < 1000; i++ {
		password, err := NewOneTimePassword()
		if err != nil {
			t.Fatal(err)
		}
		if _, dup := seen[password]; dup {
			t.Fatalf("password %q repeated within 1000 draws", password)
		}
		seen[password] = struct{}{}
	}
}

func TestOneTimePasswordUsesEverySymbol(t *testing.T) {
	// 32 symbols, 12 per password: 2000 draws leave a missing symbol with probability far below 1e-100,
	// so a bias in the byte-to-symbol mapping would show here.
	used := make(map[rune]int)
	for i := 0; i < 2000; i++ {
		password, err := NewOneTimePassword()
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range strings.ReplaceAll(password, "-", "") {
			used[r]++
		}
	}
	if len(used) != len(oneTimeAlphabet) {
		t.Fatalf("%d of %d symbols used", len(used), len(oneTimeAlphabet))
	}
	expected := 2000 * 12 / len(oneTimeAlphabet)
	for r, n := range used {
		if n < expected/2 || n > expected*3/2 {
			t.Errorf("symbol %q used %d times, expected about %d", r, n, expected)
		}
	}
}
