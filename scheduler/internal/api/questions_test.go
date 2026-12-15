package api

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// questionBody is a question request. A create needs the resource limit; an update ignores it.
func questionBody(extra map[string]any) map[string]any {
	payload := map[string]any{
		"title": "Sum", "description": "Sum without a loop.",
		"resource_limit": map[string]int{
			"cpu_time_ms": 2000, "memory_mb": 64, "max_processes": 5,
			"timeout_s": 5, "max_output_bytes": 1 << 20, "tmpfs_size_mb": 32,
		},
	}
	for k, v := range extra {
		payload[k] = v
	}
	return payload
}

// assignmentBody is an assignment create request with deadlines that let a student submit now.
func assignmentBody(extra map[string]any) map[string]any {
	payload := map[string]any{
		"title": "Words", "description": "Count words.",
		"deadline_at":   time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339Nano),
		"late_until_at": time.Now().Add(4 * time.Hour).UTC().Format(time.RFC3339Nano),
		"resource_limit": map[string]int{
			"cpu_time_ms": 1000, "memory_mb": 128, "max_processes": 16,
			"timeout_s": 5, "max_output_bytes": 1 << 20, "tmpfs_size_mb": 32,
		},
	}
	for k, v := range extra {
		payload[k] = v
	}
	return payload
}

// questionRules returns the two lists of a question's code rules; both must be present, never null.
func questionRules(t *testing.T, question map[string]any) (constructs, names []any) {
	t.Helper()
	rules, ok := question["code_rules"].(map[string]any)
	if !ok {
		t.Fatalf("code_rules = %#v, want an object", question["code_rules"])
	}
	constructs, okC := rules["constructs"].([]any)
	names, okN := rules["names"].([]any)
	if !okC || !okN {
		t.Fatalf("code_rules = %#v, want two lists (never null)", rules)
	}
	return constructs, names
}

func TestQuestionCodeRules(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", fixture.assignmentID)

	// A new question has no rule, and both lists are present and empty.
	plain, plainPayload := env.request(t, http.MethodPost, assignmentPath+"/questions", questionBody(nil), fixture.lecturerAccess)
	if plain.StatusCode != http.StatusCreated {
		t.Fatalf("create without rules = %d, %#v", plain.StatusCode, plainPayload)
	}
	if constructs, names := questionRules(t, plainPayload); len(constructs)+len(names) != 0 {
		t.Fatalf("rules without the field = %v %v, want none", constructs, names)
	}

	// Rules are normalised: fixed construct order, no duplicates.
	created, createdPayload := env.request(t, http.MethodPost, assignmentPath+"/questions", questionBody(map[string]any{
		"code_rules": map[string]any{"constructs": []string{"while", "for", "for"}, "names": []string{"sorted", "sum", "sorted"}},
	}), fixture.lecturerAccess)
	if created.StatusCode != http.StatusCreated {
		t.Fatalf("create with rules = %d, %#v", created.StatusCode, createdPayload)
	}
	constructs, names := questionRules(t, createdPayload)
	if fmt.Sprint(constructs) != "[for while]" || fmt.Sprint(names) != "[sorted sum]" {
		t.Fatalf("rules after create = %v %v", constructs, names)
	}
	questionPath := fmt.Sprintf("/api/v1/questions/%d", int64Field(t, createdPayload, "id"))

	// A student reads the rules too: the problem page lists them.
	if got, payload := env.request(t, http.MethodGet, questionPath, nil, fixture.studentAccess); got.StatusCode != http.StatusOK {
		t.Fatalf("student get = %d, %#v", got.StatusCode, payload)
	} else if constructs, names := questionRules(t, payload); fmt.Sprint(constructs) != "[for while]" || fmt.Sprint(names) != "[sorted sum]" {
		t.Fatalf("student sees rules %v %v", constructs, names)
	}

	// An update without the field keeps the rules.
	kept, keptPayload := env.request(t, http.MethodPut, questionPath, questionBody(nil), fixture.lecturerAccess)
	if kept.StatusCode != http.StatusOK {
		t.Fatalf("update without rules = %d, %#v", kept.StatusCode, keptPayload)
	}
	if constructs, names := questionRules(t, keptPayload); fmt.Sprint(constructs) != "[for while]" || fmt.Sprint(names) != "[sorted sum]" {
		t.Fatalf("rules after an update without the field = %v %v, want them kept", constructs, names)
	}

	// An update with the field replaces them, and empty lists clear them.
	changed, changedPayload := env.request(t, http.MethodPut, questionPath, questionBody(map[string]any{
		"code_rules": map[string]any{"constructs": []string{"comprehension"}, "names": []string{}},
	}), fixture.lecturerAccess)
	if changed.StatusCode != http.StatusOK {
		t.Fatalf("update with rules = %d, %#v", changed.StatusCode, changedPayload)
	}
	if constructs, names := questionRules(t, changedPayload); fmt.Sprint(constructs) != "[comprehension]" || len(names) != 0 {
		t.Fatalf("rules after an update = %v %v", constructs, names)
	}
	cleared, clearedPayload := env.request(t, http.MethodPut, questionPath, questionBody(map[string]any{
		"code_rules": map[string]any{"constructs": []string{}, "names": []string{}},
	}), fixture.lecturerAccess)
	if cleared.StatusCode != http.StatusOK {
		t.Fatalf("clear rules = %d, %#v", cleared.StatusCode, clearedPayload)
	}
	if constructs, names := questionRules(t, clearedPayload); len(constructs)+len(names) != 0 {
		t.Fatalf("rules after clearing = %v %v", constructs, names)
	}

	// Invalid rules are refused on create and on update, and change nothing.
	for _, rules := range []map[string]any{
		{"constructs": []string{"goto"}},
		{"names": []string{"not valid"}},
		{"names": []string{"os.path"}},
	} {
		created, payload := env.request(t, http.MethodPost, assignmentPath+"/questions", questionBody(map[string]any{"code_rules": rules}), fixture.lecturerAccess)
		if created.StatusCode != http.StatusBadRequest {
			t.Errorf("create with %v = %d, want 400", rules, created.StatusCode)
		}
		assertError(t, payload, "invalid_code_rules")
		updated, payload := env.request(t, http.MethodPut, questionPath, questionBody(map[string]any{"code_rules": rules}), fixture.lecturerAccess)
		if updated.StatusCode != http.StatusBadRequest {
			t.Errorf("update with %v = %d, want 400", rules, updated.StatusCode)
		}
		assertError(t, payload, "invalid_code_rules")
	}

	// The assignment itself no longer takes rules: they belong to a question.
	if r, p := env.request(t, http.MethodPut, assignmentPath, assignmentBody(map[string]any{
		"code_rules": map[string]any{"constructs": []string{"for"}},
	}), fixture.lecturerAccess); r.StatusCode != http.StatusBadRequest {
		t.Errorf("assignment update with code rules = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "invalid_request")
	}

	// Only the owner of the course changes a question: another lecturer gets 404 (object-level authz).
	if r, _ := env.request(t, http.MethodPut, questionPath, questionBody(map[string]any{"title": "Changed"}), fixture.otherLecturerAuth); r.StatusCode != http.StatusNotFound {
		t.Errorf("another lecturer's update = %d, want 404", r.StatusCode)
	}
	if r, _ := env.request(t, http.MethodPut, questionPath, questionBody(map[string]any{"title": "Changed"}), fixture.studentAccess); r.StatusCode == http.StatusOK {
		t.Errorf("a student's update = %d, want a refusal", r.StatusCode)
	}
}

// languageList reads a "languages" field of a response.
func languageList(t *testing.T, value any) string {
	t.Helper()
	items, ok := value.([]any)
	if !ok {
		t.Fatalf("languages = %#v, want a list", value)
	}
	names := make([]string, 0, len(items))
	for _, item := range items {
		name, _ := item.(string)
		names = append(names, name)
	}
	return strings.Join(names, ",")
}

func TestQuestionLanguages(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)
	fixturePath := fmt.Sprintf("/api/v1/assignments/%d", fixture.assignmentID)

	// The fixture's question was created without languages: it allows Python only.
	_, existing := env.request(t, http.MethodGet, questionOf(t, env, fixturePath), nil, fixture.studentAccess)
	if got := languageList(t, existing["languages"]); got != "python" {
		t.Fatalf("languages without the field = %q, want python", got)
	}

	// A new assignment whose first question allows JavaScript only. It keeps one question, so a submission can name it.
	created, payload := env.request(t, http.MethodPost, fixture.coursePath+"/assignments",
		assignmentBody(map[string]any{"languages": []string{"javascript"}}), fixture.lecturerAccess)
	if created.StatusCode != http.StatusCreated {
		t.Fatalf("create javascript = %d, %#v", created.StatusCode, payload)
	}
	jsAssignmentID := int64Field(t, payload, "id")
	jsAssignmentPath := fmt.Sprintf("/api/v1/assignments/%d", jsAssignmentID)
	jsQuestionPath := questionOf(t, env, jsAssignmentPath)
	if _, question := env.request(t, http.MethodGet, jsQuestionPath, nil, fixture.lecturerAccess); languageList(t, question["languages"]) != "javascript" {
		t.Fatalf("question 1 languages = %#v, want javascript", question["languages"])
	}

	// A new question is refused with an unknown language, a wrong case, an empty list, or rules that need Python alone.
	for _, tc := range []struct {
		name  string
		extra map[string]any
		code  string
	}{
		{"an unknown language", map[string]any{"languages": []string{"cobol"}}, "invalid_language"},
		{"a language with the wrong case", map[string]any{"languages": []string{"JavaScript"}}, "invalid_language"},
		{"an empty list", map[string]any{"languages": []string{}}, "invalid_language"},
		{"code rules for javascript", map[string]any{
			"languages": []string{"javascript"}, "code_rules": map[string]any{"constructs": []string{"for"}},
		}, "invalid_code_rules"},
		{"code rules for python and javascript", map[string]any{
			"languages": []string{"javascript", "python"}, "code_rules": map[string]any{"constructs": []string{"for"}},
		}, "invalid_code_rules"},
	} {
		if r, p := env.request(t, http.MethodPost, fixturePath+"/questions", questionBody(tc.extra), fixture.lecturerAccess); r.StatusCode != http.StatusBadRequest {
			t.Errorf("create with %s = %d, %#v; want 400", tc.name, r.StatusCode, p)
		} else {
			assertError(t, p, tc.code)
		}
	}

	// Adding Python makes two languages. The list is returned in the order of the language package.
	both, bothPayload := env.request(t, http.MethodPut, jsQuestionPath,
		questionBody(map[string]any{"languages": []string{"javascript", "python"}}), fixture.lecturerAccess)
	if both.StatusCode != http.StatusOK || languageList(t, bothPayload["languages"]) != "python,javascript" {
		t.Fatalf("add python = %d, %#v; want python,javascript", both.StatusCode, bothPayload)
	}
	// Code rules need Python to be the only language.
	if r, p := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{
		"code_rules": map[string]any{"constructs": []string{"for"}},
	}), fixture.lecturerAccess); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("rules with two languages = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "invalid_code_rules")
	}

	// A student who submits must choose: two languages, no language named.
	if r, p := env.upload(t, jsAssignmentID, "solution.js", []byte("console.log(1)"), fixture.studentAccess); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("no language for two languages = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "language_required")
	}
	// A language the question does not allow is refused, even with a matching extension.
	if r, p := env.uploadIn(t, jsAssignmentID, "typescript", "solution.ts", []byte("console.log(1)"), fixture.studentAccess); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("typescript on a python and javascript question = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "language_not_allowed")
	}
	// The file must have the extension of the language the student chose.
	wrong, wrongPayload := env.uploadIn(t, jsAssignmentID, "javascript", "solution.py", []byte("console.log(1)"), fixture.studentAccess)
	if wrong.StatusCode != http.StatusBadRequest {
		t.Fatalf("a .py file sent as javascript = %d, %#v; want 400", wrong.StatusCode, wrongPayload)
	}
	assertError(t, wrongPayload, "invalid_file")
	if message := errorMessage(t, wrongPayload); !strings.Contains(message, ".js") {
		t.Errorf("the message %q does not name .js", message)
	}

	// Each submission is stored in the language it was sent in: the same question takes both.
	js, jsPayload := env.uploadIn(t, jsAssignmentID, "javascript", "solution.JS", []byte("console.log(1)"), fixture.studentAccess)
	if js.StatusCode != http.StatusAccepted {
		t.Fatalf("a .js file as javascript = %d, %#v; want 202", js.StatusCode, jsPayload)
	}
	py, pyPayload := env.uploadIn(t, jsAssignmentID, "python", "solution.py", []byte("print(1)"), fixture.studentAccess)
	if py.StatusCode != http.StatusAccepted {
		t.Fatalf("a .py file as python = %d, %#v; want 202", py.StatusCode, pyPayload)
	}
	var codePath, jsLanguage, pyLanguage string
	if err := env.pool.QueryRow(t.Context(), `SELECT code_path, language FROM submissions WHERE id = $1`,
		int64Field(t, jsPayload, "id")).Scan(&codePath, &jsLanguage); err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(codePath, ".js") || jsLanguage != "javascript" {
		t.Errorf("javascript submission stored as %q in %q, want a .js file in javascript", codePath, jsLanguage)
	}
	if err := env.pool.QueryRow(t.Context(), `SELECT language FROM submissions WHERE id = $1`,
		int64Field(t, pyPayload, "id")).Scan(&pyLanguage); err != nil || pyLanguage != "python" {
		t.Fatalf("python submission language = %q, %v; want python", pyLanguage, err)
	}

	// Removing javascript is allowed even though submissions exist: they keep their language, new uploads do not get it.
	if r, p := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{
		"languages": []string{"python"}, "code_rules": map[string]any{"constructs": []string{}, "names": []string{}},
	}), fixture.lecturerAccess); r.StatusCode != http.StatusOK || languageList(t, p["languages"]) != "python" {
		t.Fatalf("remove javascript after submissions = %d, %#v; want 200 with python only", r.StatusCode, p)
	}
	if err := env.pool.QueryRow(t.Context(), `SELECT language FROM submissions WHERE id = $1`,
		int64Field(t, jsPayload, "id")).Scan(&jsLanguage); err != nil || jsLanguage != "javascript" {
		t.Fatalf("the earlier submission language = %q, %v after the removal; want javascript", jsLanguage, err)
	}
	if r, p := env.uploadIn(t, jsAssignmentID, "javascript", "again.js", []byte("console.log(2)"), fixture.studentAccess); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("javascript after its removal = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "language_not_allowed")
	}

	// An update that does not mention the languages keeps them.
	if r, p := env.request(t, http.MethodPut, jsQuestionPath, questionBody(nil), fixture.lecturerAccess); r.StatusCode != http.StatusOK || languageList(t, p["languages"]) != "python" {
		t.Fatalf("update without the languages = %d, %#v; want them kept", r.StatusCode, p)
	}
}

func TestQuestionTypeScript(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)

	// A TypeScript assignment takes no code rules, on create or as a question.
	if r, p := env.request(t, http.MethodPost, fixture.coursePath+"/assignments",
		assignmentBody(map[string]any{"languages": []string{"typescript"}, "code_rules": map[string]any{"constructs": []string{"for"}}}),
		fixture.lecturerAccess); r.StatusCode != http.StatusBadRequest {
		t.Errorf("code rules for typescript on create = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "invalid_code_rules")
	}
	created, got := env.request(t, http.MethodPost, fixture.coursePath+"/assignments",
		assignmentBody(map[string]any{"languages": []string{"typescript"}}), fixture.lecturerAccess)
	if created.StatusCode != http.StatusCreated {
		t.Fatalf("create typescript = %d, %#v", created.StatusCode, got)
	}
	id := int64Field(t, got, "id")
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", id)
	if _, question := env.request(t, http.MethodGet, questionOf(t, env, assignmentPath), nil, fixture.lecturerAccess); languageList(t, question["languages"]) != "typescript" {
		t.Fatalf("question 1 languages = %#v, want typescript", question["languages"])
	}
	if r, p := env.request(t, http.MethodPost, assignmentPath+"/questions", questionBody(map[string]any{
		"languages": []string{"typescript"}, "code_rules": map[string]any{"constructs": []string{"for"}, "names": []string{}},
	}), fixture.lecturerAccess); r.StatusCode != http.StatusBadRequest {
		t.Errorf("code rules for typescript question = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "invalid_code_rules")
	}

	// Only .ts is accepted, and a student is told so.
	for _, name := range []string{"solution.js", "solution.py", "solution.tsx"} {
		r, p := env.upload(t, id, name, []byte("console.log(1)"), fixture.studentAccess)
		if r.StatusCode != http.StatusBadRequest {
			t.Fatalf("%s for a typescript question = %d, %#v; want 400", name, r.StatusCode, p)
		}
		assertError(t, p, "invalid_file")
		if message := errorMessage(t, p); !strings.Contains(message, ".ts") {
			t.Errorf("the message %q does not name .ts", message)
		}
	}
	accepted, acceptedPayload := env.upload(t, id, "solution.TS", []byte("const n: number = 1"), fixture.studentAccess)
	if accepted.StatusCode != http.StatusAccepted {
		t.Fatalf("a .ts file = %d, %#v; want 202", accepted.StatusCode, acceptedPayload)
	}
	var codePath string
	if err := env.pool.QueryRow(t.Context(), `SELECT code_path FROM submissions WHERE id = $1`, int64Field(t, acceptedPayload, "id")).Scan(&codePath); err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(codePath, ".ts") {
		t.Errorf("stored name %q does not end in .ts", codePath)
	}
}
