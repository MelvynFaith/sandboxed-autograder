// Code rules of an assignment (FR-07): constructs and names the student's code may not use. The
// Harness checks them before it runs a test case; the dashboard only edits and lists them.

export const constructOptions = [
  { value: 'for', label: 'Perulangan for', example: 'for i in range(n)' },
  { value: 'while', label: 'Perulangan while', example: 'while kondisi' },
  {
    value: 'comprehension',
    label: 'Comprehension dan generator expression',
    example: '[x for x in data]',
  },
  { value: 'import', label: 'import', example: 'import math' },
]

export const maxForbiddenNames = 20
export const maxForbiddenNameLength = 64

const constructValues = new Set(constructOptions.map((option) => option.value))
const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/

// An answer without code_rules (an older server) means no rule.
export function readCodeRules(value) {
  const constructs = Array.isArray(value?.constructs)
    ? value.constructs.filter((item) => constructValues.has(item))
    : []
  const names = Array.isArray(value?.names)
    ? value.names.filter((item) => typeof item === 'string')
    : []
  return { constructs, names }
}

export function hasCodeRules(rules) {
  return rules.constructs.length > 0 || rules.names.length > 0
}

// The names field is one line: names separated by commas, spaces or both.
export function formatNames(names) {
  return names.join(', ')
}

export function parseNames(text) {
  const names = []
  for (const name of text.split(/[\s,]+/)) {
    if (name && !names.includes(name)) {
      names.push(name)
    }
  }
  return names
}

// Returns an error message, or null when the rules can be sent.
export function validateCodeRules({ constructs, names }) {
  if (constructs.some((item) => !constructValues.has(item))) {
    return 'Aturan kode memuat konstruksi yang tidak dikenal.'
  }
  if (names.length > maxForbiddenNames) {
    return `Library atau fungsi yang dilarang maksimal ${maxForbiddenNames}.`
  }
  const bad = names.find((name) => name.length > maxForbiddenNameLength || !identifier.test(name))
  if (bad !== undefined) {
    return `"${bad}" bukan nama pengenal Python (huruf, angka, garis bawah, tidak diawali angka, maksimal ${maxForbiddenNameLength} karakter).`
  }
  return null
}

// One sentence per rule, for the student's problem page.
export function describeCodeRules(rules) {
  const lines = constructOptions
    .filter((option) => rules.constructs.includes(option.value))
    .map((option) => `${option.label} tidak boleh dipakai.`)
  if (rules.names.length > 0) {
    lines.push(`Nama ini tidak boleh muncul di kode: ${rules.names.join(', ')}.`)
  }
  return lines
}
