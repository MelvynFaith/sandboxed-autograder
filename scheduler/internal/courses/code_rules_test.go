package courses_test

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
)

func TestNormalizeCodeRulesKeepsValidRules(t *testing.T) {
	got, err := courses.NormalizeCodeRules(courses.CodeRules{
		Constructs: []string{"import", "for", "for"},
		Names:      []string{"sorted", "sum", "sorted", "_private", "Map2"},
	})
	if err != nil {
		t.Fatalf("NormalizeCodeRules: %v", err)
	}
	if want := []string{"for", "import"}; !slices.Equal(got.Constructs, want) {
		t.Errorf("constructs = %v, want %v (fixed order, no duplicate)", got.Constructs, want)
	}
	if want := []string{"sorted", "sum", "_private", "Map2"}; !slices.Equal(got.Names, want) {
		t.Errorf("names = %v, want %v (order kept, no duplicate)", got.Names, want)
	}
}

func TestNormalizeCodeRulesTurnsNilIntoEmptyLists(t *testing.T) {
	got, err := courses.NormalizeCodeRules(courses.CodeRules{})
	if err != nil {
		t.Fatalf("NormalizeCodeRules: %v", err)
	}
	if got.Constructs == nil || got.Names == nil || len(got.Constructs)+len(got.Names) != 0 {
		t.Errorf("rules = %#v, want two empty non-nil lists", got)
	}
}

func TestNormalizeCodeRulesRejects(t *testing.T) {
	names21 := make([]string, 21)
	for i := range names21 {
		names21[i] = "n" + strings.Repeat("x", i)
	}
	tests := []struct {
		name  string
		rules courses.CodeRules
	}{
		{"an unknown construct", courses.CodeRules{Constructs: []string{"goto"}}},
		{"a construct in the wrong case", courses.CodeRules{Constructs: []string{"FOR"}}},
		{"an empty name", courses.CodeRules{Names: []string{""}}},
		{"a name with a space", courses.CodeRules{Names: []string{"a b"}}},
		{"a name that starts with a digit", courses.CodeRules{Names: []string{"1x"}}},
		{"a dotted name", courses.CodeRules{Names: []string{"os.path"}}},
		{"a name with a line break", courses.CodeRules{Names: []string{"a\nb"}}},
		{"a name over 64 characters", courses.CodeRules{Names: []string{strings.Repeat("a", 65)}}},
		{"more than 20 names", courses.CodeRules{Names: names21}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := courses.NormalizeCodeRules(tc.rules); !errors.Is(err, courses.ErrInvalidCodeRules) {
				t.Fatalf("error = %v, want ErrInvalidCodeRules", err)
			}
		})
	}
}

func TestNormalizeCodeRulesAcceptsTheLimits(t *testing.T) {
	names := make([]string, courses.MaxForbiddenNames)
	for i := range names {
		names[i] = "n" + strings.Repeat("x", i)
	}
	names[0] = strings.Repeat("a", courses.MaxForbiddenNameLen)
	if _, err := courses.NormalizeCodeRules(courses.CodeRules{Names: names}); err != nil {
		t.Fatalf("20 names with one of 64 characters: %v", err)
	}
}
