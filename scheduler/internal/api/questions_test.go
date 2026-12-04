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

func TestQuestionLanguage(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)
	fixturePath := fmt.Sprintf("/api/v1/assignments/%d", fixture.assignmentID)

	// The fixture's question was created without a language: it is Python.
	_, existing := env.request(t, http.MethodGet, questionOf(t, env, fixturePath), nil, fixture.studentAccess)
	if existing["language"] != "python" {
		t.Fatalf("language without the field = %#v, want python", existing["language"])
	}

	// A new assignment whose first question is JavaScript. It keeps one question, so a submission can name it.
	created, payload := env.request(t, http.MethodPost, fixture.coursePath+"/assignments",
		assignmentBody(map[string]any{"language": "javascript"}), fixture.lecturerAccess)
	if created.StatusCode != http.StatusCreated {
		t.Fatalf("create javascript = %d, %#v", created.StatusCode, payload)
	}
	jsAssignmentID := int64Field(t, payload, "id")
	jsAssignmentPath := fmt.Sprintf("/api/v1/assignments/%d", jsAssignmentID)
	jsQuestionPath := questionOf(t, env, jsAssignmentPath)
	if _, question := env.request(t, http.MethodGet, jsQuestionPath, nil, fixture.lecturerAccess); question["language"] != "javascript" {
		t.Fatalf("question 1 language = %#v, want javascript", question["language"])
	}

	// A new question is refused with an unknown language, a wrong case, an empty language, or rules.
	for _, tc := range []struct {
		name  string
		extra map[string]any
		code  string
	}{
		{"an unknown language", map[string]any{"language": "cobol"}, "invalid_language"},
		{"a language with the wrong case", map[string]any{"language": "JavaScript"}, "invalid_language"},
		{"an empty language", map[string]any{"language": ""}, "invalid_language"},
		{"code rules for javascript", map[string]any{"language": "javascript", "code_rules": map[string]any{"constructs": []string{"for"}}}, "invalid_code_rules"},
	} {
		if r, p := env.request(t, http.MethodPost, fixturePath+"/questions", questionBody(tc.extra), fixture.lecturerAccess); r.StatusCode != http.StatusBadRequest {
			t.Errorf("create with %s = %d, %#v; want 400", tc.name, r.StatusCode, p)
		} else {
			assertError(t, p, tc.code)
		}
	}

	// Changing the language is free while nobody has submitted; the rules must fit the new language.
	switched, switchedPayload := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{"language": "python"}), fixture.lecturerAccess)
	if switched.StatusCode != http.StatusOK || switchedPayload["language"] != "python" {
		t.Fatalf("switch to python = %d, %#v", switched.StatusCode, switchedPayload)
	}
	if rules, rulesPayload := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{
		"code_rules": map[string]any{"constructs": []string{"for"}},
	}), fixture.lecturerAccess); rules.StatusCode != http.StatusOK {
		t.Fatalf("rules on python = %d, %#v", rules.StatusCode, rulesPayload)
	}
	blocked, blockedPayload := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{"language": "javascript"}), fixture.lecturerAccess)
	if blocked.StatusCode != http.StatusBadRequest {
		t.Fatalf("switch to javascript with rules = %d, %#v; want 400", blocked.StatusCode, blockedPayload)
	}
	assertError(t, blockedPayload, "invalid_code_rules")
	if r, p := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{
		"language": "javascript", "code_rules": map[string]any{"constructs": []string{}, "names": []string{}},
	}), fixture.lecturerAccess); r.StatusCode != http.StatusOK || p["language"] != "javascript" {
		t.Fatalf("switch to javascript and clear the rules = %d, %#v", r.StatusCode, p)
	}

	// An update that does not mention the language keeps it.
	if r, p := env.request(t, http.MethodPut, jsQuestionPath, questionBody(nil), fixture.lecturerAccess); r.StatusCode != http.StatusOK || p["language"] != "javascript" {
		t.Fatalf("update without the language = %d, %#v; want it kept", r.StatusCode, p)
	}

	// The extension must be the language's, and a student sees which one it is.
	wrong, wrongPayload := env.upload(t, jsAssignmentID, "solution.py", []byte("console.log(1)"), fixture.studentAccess)
	if wrong.StatusCode != http.StatusBadRequest {
		t.Fatalf("a .py file for a javascript question = %d, %#v; want 400", wrong.StatusCode, wrongPayload)
	}
	assertError(t, wrongPayload, "invalid_file")
	if message := errorMessage(t, wrongPayload); !strings.Contains(message, ".js") {
		t.Errorf("the message %q does not name .js", message)
	}
	pyWrong, pyWrongPayload := env.upload(t, fixture.assignmentID, "solution.js", []byte("print(1)"), fixture.studentAccess)
	if pyWrong.StatusCode != http.StatusBadRequest {
		t.Fatalf("a .js file for a python question = %d, %#v; want 400", pyWrong.StatusCode, pyWrongPayload)
	}
	if message := errorMessage(t, pyWrongPayload); !strings.Contains(message, ".py") {
		t.Errorf("the message %q does not name .py", message)
	}

	// The matching extension is accepted and the file is stored with it.
	accepted, acceptedPayload := env.upload(t, jsAssignmentID, "solution.JS", []byte("console.log(1)"), fixture.studentAccess)
	if accepted.StatusCode != http.StatusAccepted {
		t.Fatalf("a .js file for a javascript question = %d, %#v; want 202", accepted.StatusCode, acceptedPayload)
	}
	var codePath string
	if err := env.pool.QueryRow(t.Context(), `SELECT code_path FROM submissions WHERE id = $1`, int64Field(t, acceptedPayload, "id")).Scan(&codePath); err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(codePath, ".js") {
		t.Errorf("stored name %q does not end in .js", codePath)
	}

	// Now it is locked, but saying the same language again is not a change.
	locked, lockedPayload := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{"language": "python"}), fixture.lecturerAccess)
	if locked.StatusCode != http.StatusConflict {
		t.Fatalf("change after a submission = %d, %#v; want 409", locked.StatusCode, lockedPayload)
	}
	assertError(t, lockedPayload, "language_locked")
	if r, p := env.request(t, http.MethodPut, jsQuestionPath, questionBody(map[string]any{"language": "javascript"}), fixture.lecturerAccess); r.StatusCode != http.StatusOK {
		t.Fatalf("the same language after a submission = %d, %#v; want 200", r.StatusCode, p)
	}
	var stored string
	if err := env.pool.QueryRow(t.Context(), `SELECT language FROM questions WHERE id = $1`, firstQuestionID(t, env, jsAssignmentPath)).Scan(&stored); err != nil || stored != "javascript" {
		t.Fatalf("stored language = %q, %v after the refused change", stored, err)
	}
}

func TestQuestionTypeScript(t *testing.T) {
	env := newTestEnvironment(t)
	fixture := newSubmissionFixture(t, env)
	disableSubmissionRateLimits(t, env)

	// A TypeScript assignment takes no code rules, on create or as a question.
	if r, p := env.request(t, http.MethodPost, fixture.coursePath+"/assignments",
		assignmentBody(map[string]any{"language": "typescript", "code_rules": map[string]any{"constructs": []string{"for"}}}),
		fixture.lecturerAccess); r.StatusCode != http.StatusBadRequest {
		t.Errorf("code rules for typescript on create = %d, %#v; want 400", r.StatusCode, p)
	} else {
		assertError(t, p, "invalid_code_rules")
	}
	created, got := env.request(t, http.MethodPost, fixture.coursePath+"/assignments",
		assignmentBody(map[string]any{"language": "typescript"}), fixture.lecturerAccess)
	if created.StatusCode != http.StatusCreated {
		t.Fatalf("create typescript = %d, %#v", created.StatusCode, got)
	}
	id := int64Field(t, got, "id")
	assignmentPath := fmt.Sprintf("/api/v1/assignments/%d", id)
	if _, question := env.request(t, http.MethodGet, questionOf(t, env, assignmentPath), nil, fixture.lecturerAccess); question["language"] != "typescript" {
		t.Fatalf("question 1 language = %#v, want typescript", question["language"])
	}
	if r, p := env.request(t, http.MethodPost, assignmentPath+"/questions", questionBody(map[string]any{
		"language": "typescript", "code_rules": map[string]any{"constructs": []string{"for"}, "names": []string{}},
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
