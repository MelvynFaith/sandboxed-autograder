package courses_test

import (
	"errors"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
)

func TestCheckRulesForLanguages(t *testing.T) {
	none := courses.CodeRules{Constructs: []string{}, Names: []string{}}
	loops := courses.CodeRules{Constructs: []string{"for"}, Names: []string{}}
	names := courses.CodeRules{Constructs: []string{}, Names: []string{"eval"}}
	tests := []struct {
		name      string
		languages []string
		rules     courses.CodeRules
		want      error
	}{
		{"python with rules", []string{"python"}, loops, nil},
		{"python with names", []string{"python"}, names, nil},
		{"python without rules", []string{"python"}, none, nil},
		{"javascript without rules", []string{"javascript"}, none, nil},
		{"javascript with nil lists", []string{"javascript"}, courses.CodeRules{}, nil},
		{"javascript with a construct", []string{"javascript"}, loops, courses.ErrCodeRulesNotSupported},
		{"javascript with a name", []string{"javascript"}, names, courses.ErrCodeRulesNotSupported},
		{"python and javascript with rules", []string{"python", "javascript"}, loops, courses.ErrCodeRulesNotSupported},
		{"python and javascript without rules", []string{"python", "javascript"}, none, nil},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := courses.CheckRulesForLanguages(tc.languages, tc.rules); !errors.Is(got, tc.want) {
				t.Fatalf("error = %v, want %v", got, tc.want)
			}
		})
	}
}
