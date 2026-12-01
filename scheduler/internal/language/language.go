// Package language lists the programming languages an assignment can ask for (SRS 2.6) and what the
// scheduler needs to know about each: the name stored in assignments.language and the file extension
// a submission must have. How a language is run is the Harness's business (grader/harness/languages.py);
// the names here must stay identical to the ones there and to the CHECK of migrations 000006 and 000007.
package language

import (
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

// Matches reports whether filename has the extension of the language, ignoring case.
func Matches(name, filename string) bool {
	ext, ok := extensions[name]
	return ok && strings.EqualFold(filepath.Ext(filename), ext)
}
