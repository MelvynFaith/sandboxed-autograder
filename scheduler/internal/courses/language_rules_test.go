package courses_test

import (
	"errors"
	"testing"

	"github.com/MelvynFaith/sandboxed-autograder/scheduler/internal/courses"
)

func TestCheckRulesForLanguage(t *testing.T) {
	none := courses.CodeRules{Constructs: []string{}, Names: []string{}}
	loops := courses.CodeRules{Constructs: []string{"for"}, Names: []string{}}
	names := courses.CodeRules{Constructs: []string{}, Names: []string{"eval"}}
	tests := []struct {
		name  string
		lang  string
		rules courses.CodeRules
		want  error
	}{
		{"python with rules", "python", loops, nil},
		{"python with names", "python", names, nil},
		{"python without rules", "python", none, nil},
		{"javascript without rules", "javascript", none, nil},
		{"javascript with nil lists", "javascript", courses.CodeRules{}, nil},
		{"javascript with a construct", "javascript", loops, courses.ErrCodeRulesNotSupported},
		{"javascript with a name", "javascript", names, courses.ErrCodeRulesNotSupported},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := courses.CheckRulesForLanguage(tc.lang, tc.rules); !errors.Is(got, tc.want) {
				t.Fatalf("error = %v, want %v", got, tc.want)
			}
		})
	}
}
