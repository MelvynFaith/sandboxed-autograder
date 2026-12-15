package auth

import (
	"errors"
	"strings"
	"testing"
)

func TestCheckNewPassword(t *testing.T) {
	const name, email = "Ani Wijaya", "ani.wijaya@example.test"
	tests := []struct {
		password string
		want     string // a fragment of the message, or "" for an accepted password
	}{
		// Accepted: no composition rule, any script, a passphrase of plain words.
		{"correct horse battery staple", ""},
		{"alllowercaseletters", ""},
		{"Wm7#kq-vz4tL", ""},
		{"kata sandi saya yang panjang", ""},
		{"パスワードを変更する", ""},
		{"Welcome-to-UKWMS-Surabaya", ""},
		{"exactly8", ""},
		{strings.Repeat("ab", 512), ""},

		// Length is counted in characters, not bytes.
		{"short", "minimal 8 karakter"},
		{"1234567", "minimal 8 karakter"},
		{"日本語のパスワ", "minimal 8 karakter"}, // 7 characters, 21 bytes
		{"", "minimal 8 karakter"},
		{strings.Repeat("a", 1025), "terlalu panjang"},

		// One character repeated.
		{"aaaaaaaa", "satu karakter"},
		{"        ", "satu karakter"},

		// The common ones, in any case and with the endings people add.
		{"password", "terlalu umum"},
		{"PASSWORD", "terlalu umum"},
		{"Password123!", "terlalu umum"},
		{"password2026", "terlalu umum"},
		{"12345678", "terlalu umum"},
		{"qwerty123", "terlalu umum"},
		{"Qwertyuiop", "terlalu umum"},
		{"iloveyou", "terlalu umum"},
		{"Indonesia2026", "terlalu umum"},
		{"ukwms2026", "terlalu umum"},
		{"Admin#2026", "terlalu umum"},

		// The person's own name and address.
		{"ani wijaya", "nama atau email"},
		{"Ani.Wijaya", "nama atau email"},
		{"ANI.WIJAYA@EXAMPLE.TEST", "nama atau email"},
	}
	for _, test := range tests {
		t.Run(test.password, func(t *testing.T) {
			err := CheckNewPassword(test.password, name, email)
			if test.want == "" {
				if err != nil {
					t.Fatalf("%q refused: %v", test.password, err)
				}
				return
			}
			var policy *PolicyError
			if !errors.As(err, &policy) || !strings.Contains(policy.Message, test.want) {
				t.Fatalf("%q: error = %v; want a policy error containing %q", test.password, err, test.want)
			}
		})
	}
}

func TestCheckNewPasswordDoesNotRefuseAWordThatOnlyStartsLikeACommonOne(t *testing.T) {
	// "password" followed by letters is a different, longer word; only digits and punctuation are stripped.
	for _, ok := range []string{"passwordmanager", "welcomehome2026", "adminitrative-staff", "testing-the-limits"} {
		if err := CheckNewPassword(ok, "Ani", "ani@example.test"); err != nil {
			t.Errorf("%q refused: %v", ok, err)
		}
	}
}

func TestEveryCommonPasswordIsLowerCaseAndUnique(t *testing.T) {
	for word := range commonPasswords {
		if word != strings.ToLower(word) || word == "" {
			t.Errorf("entry %q is not lower case or is empty", word)
		}
	}
	if len(commonPasswords) < 100 {
		t.Errorf("the list has %d entries; it was cut by mistake", len(commonPasswords))
	}
}

func TestTheOneTimePasswordPassesThePolicy(t *testing.T) {
	// A person who keeps the generated password as their own would still be fine, so the two must agree.
	for i := 0; i < 200; i++ {
		password, err := NewOneTimePassword()
		if err != nil {
			t.Fatal(err)
		}
		if err := CheckNewPassword(password, "Ani", "ani@example.test"); err != nil {
			t.Fatalf("one-time password %q refused: %v", password, err)
		}
	}
}
