package language_test

import (
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/language"
)

func TestEveryListedLanguageIsValidAndHasAnExtension(t *testing.T) {
	if !language.Valid(language.Default) {
		t.Fatalf("the default language %q is not valid", language.Default)
	}
	for _, name := range language.Names() {
		ext, ok := language.Extension(name)
		if !language.Valid(name) || !ok || len(ext) < 2 || ext[0] != '.' {
			t.Errorf("%s: valid %t, extension %q", name, language.Valid(name), ext)
		}
	}
}

func TestUnknownLanguagesAreRefused(t *testing.T) {
	for _, name := range []string{"", "Python", "TypeScript", "go", "py", " python", "ts"} {
		if language.Valid(name) {
			t.Errorf("%q is valid", name)
		}
		if _, ok := language.Extension(name); ok {
			t.Errorf("%q has an extension", name)
		}
		if language.Matches(name, "main.py") {
			t.Errorf("%q matches a file", name)
		}
	}
}

func TestMatchesTheExtensionIgnoringCase(t *testing.T) {
	tests := []struct {
		name, file string
		want       bool
	}{
		{"python", "main.py", true},
		{"python", "MAIN.PY", true},
		{"python", "main.js", false},
		{"python", "main.py.txt", false},
		{"python", "py", false},
		{"javascript", "solution.js", true},
		{"javascript", "solution.JS", true},
		{"javascript", "solution.py", false},
		{"javascript", "solution.mjs", false},
		{"javascript", ".js", true},
		{"typescript", "solution.ts", true},
		{"typescript", "solution.TS", true},
		{"typescript", "solution.js", false},
		{"typescript", "solution.tsx", false},
		{"javascript", "solution.ts", false},
	}
	for _, tc := range tests {
		if got := language.Matches(tc.name, tc.file); got != tc.want {
			t.Errorf("Matches(%q, %q) = %t, want %t", tc.name, tc.file, got, tc.want)
		}
	}
}
