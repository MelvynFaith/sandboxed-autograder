package courses

import (
	"errors"
	"fmt"
	"regexp"
	"slices"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/language"
)

// Limits of the code rules of an assignment (FR-07). They match the CHECK constraints of migration
// 000005 and the Harness, which validates the rules again.
const (
	MaxForbiddenNames   = 20
	MaxForbiddenNameLen = 64
)

// Constructs a lecturer can forbid, in the order they are stored and shown.
var codeConstructs = []string{"for", "while", "comprehension", "import"}

// ErrInvalidCodeRules is wrapped by every error NormalizeCodeRules returns.
var ErrInvalidCodeRules = errors.New("invalid code rules")

var (
	// ErrCodeRulesNotSupported means code rules were given for a language other than Python: the
	// Harness reads Python syntax only.
	ErrCodeRulesNotSupported = errors.New("code rules exist for python only")

	// ErrLanguageLocked means the language of an assignment that already has submissions was changed.
	ErrLanguageLocked = errors.New("the language cannot change once the assignment has submissions")
)

// CheckRulesForLanguage returns ErrCodeRulesNotSupported if the rules are not empty and the language is
// not Python.
func CheckRulesForLanguage(lang string, rules CodeRules) error {
	if lang != language.Default && (len(rules.Constructs) > 0 || len(rules.Names) > 0) {
		return ErrCodeRulesNotSupported
	}
	return nil
}

var identifier = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// CodeRules are the constructs and names the student's code may not use in one assignment. Both
// lists are empty, never nil, when the assignment has no rule.
type CodeRules struct {
	Constructs []string `json:"constructs"`
	Names      []string `json:"names"`
}

// NormalizeCodeRules checks the rules and returns them without duplicates: constructs in a fixed
// order, names in the order given. A nil list becomes an empty one.
func NormalizeCodeRules(rules CodeRules) (CodeRules, error) {
	out := CodeRules{Constructs: []string{}, Names: []string{}}
	for _, construct := range rules.Constructs {
		if !slices.Contains(codeConstructs, construct) {
			return CodeRules{}, fmt.Errorf("%w: unknown construct %q", ErrInvalidCodeRules, construct)
		}
	}
	for _, construct := range codeConstructs {
		if slices.Contains(rules.Constructs, construct) {
			out.Constructs = append(out.Constructs, construct)
		}
	}
	for _, name := range rules.Names {
		if len(name) > MaxForbiddenNameLen || !identifier.MatchString(name) {
			return CodeRules{}, fmt.Errorf("%w: %q is not a Python identifier of at most %d characters",
				ErrInvalidCodeRules, name, MaxForbiddenNameLen)
		}
		if !slices.Contains(out.Names, name) {
			out.Names = append(out.Names, name)
		}
	}
	if len(out.Names) > MaxForbiddenNames {
		return CodeRules{}, fmt.Errorf("%w: at most %d names", ErrInvalidCodeRules, MaxForbiddenNames)
	}
	return out, nil
}
