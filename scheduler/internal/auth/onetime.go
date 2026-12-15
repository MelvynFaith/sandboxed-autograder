package auth

import (
	"crypto/rand"
	"fmt"
)

// oneTimeAlphabet has 32 symbols: the letters and digits left once the ones that look alike are
// dropped (no I, O, 0 or 1). 32 divides 256, so a random byte maps to a symbol without bias.
const oneTimeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

const (
	oneTimeGroups    = 3
	oneTimeGroupSize = 4
)

// NewOneTimePassword returns a random password for an account that an administrator creates, such as
// "K7QM-2XWD-9HPT": 12 symbols of 5 bits each, 60 bits in all, from crypto/rand. The administrator
// reads or prints it, so it avoids look-alike symbols and is written in groups. The owner must replace
// it at the first login (users.must_change_password), so it only has to survive that one hand-over.
func NewOneTimePassword() (string, error) {
	raw := make([]byte, oneTimeGroups*oneTimeGroupSize)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate one-time password: %w", err)
	}
	out := make([]byte, 0, len(raw)+oneTimeGroups-1)
	for i, b := range raw {
		if i > 0 && i%oneTimeGroupSize == 0 {
			out = append(out, '-')
		}
		out = append(out, oneTimeAlphabet[b%byte(len(oneTimeAlphabet))])
	}
	return string(out), nil
}
