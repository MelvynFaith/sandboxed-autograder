// Package language lists the programming languages a question can allow (SRS 2.6) and what the
// scheduler needs to know about each: the name stored in questions.languages and submissions.language and
// the file extension a submission must have. How a language is run is the Harness's business
// (grader/harness/languages.py); the names here must stay identical to the ones there and to the CHECK
// constraints of migrations 000006, 000007 and 000012.
package language

import (
	"errors"
	"path/filepath"
	"strings"
)

// Default is the language of an assignment that does not say, and of every assignment created before
// migration 000006.
const Default = "python"

var extensions = map[string]string{
	"python":     ".py",
	"javascript": ".js",
	"typescript": ".ts",
}

// Names returns every language, in the order the dashboard offers them.
func Names() []string { return []string{"python", "javascript", "typescript"} }

// Valid reports whether name is a language an assignment can ask for.
func Valid(name string) bool {
	_, ok := extensions[name]
	return ok
}

// Extension returns the file extension, with the dot, of the language's source files.
func Extension(name string) (string, bool) {
	ext, ok := extensions[name]
	return ext, ok
}

// ErrNoLanguage means a question was given no language at all: it must allow at least one.
var ErrNoLanguage = errors.New("language: at least one language is required")

// ErrUnknown means a list names a language that does not exist.
var ErrUnknown = errors.New("language: unknown language")

// Normalize checks a list of languages a question allows and returns it in the order of Names(), without
// repeats. It returns ErrNoLanguage for an empty list and ErrUnknown for a name that is not a language.
func Normalize(names []string) ([]string, error) {
	if len(names) == 0 {
		return nil, ErrNoLanguage
	}
	chosen := make(map[string]bool, len(names))
	for _, name := range names {
		if !Valid(name) {
			return nil, ErrUnknown
		}
		chosen[name] = true
	}
	out := make([]string, 0, len(chosen))
	for _, name := range Names() {
		if chosen[name] {
			out = append(out, name)
		}
	}
	return out, nil
}

// Contains reports whether name is one of the languages.
func Contains(languages []string, name string) bool {
	for _, language := range languages {
		if language == name {
			return true
		}
	}
	return false
}

// Matches reports whether filename has the extension of the language, ignoring case.
func Matches(name, filename string) bool {
	ext, ok := extensions[name]
	return ok && strings.EqualFold(filepath.Ext(filename), ext)
}
