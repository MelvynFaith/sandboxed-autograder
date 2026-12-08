// Search for the command palette: every word of the query must be found in an entry, and an entry that
// starts with the word comes before one that only contains it. No fuzzy matching: a result a person
// cannot explain ("why is this here?") is worse than a missing one.

// Lower case and without accents, so "Pemrograman" and "pemrogramán" meet.
export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
}

export function tokenize(query) {
  return normalize(query).split(/\s+/).filter(Boolean)
}

// Lower is better, null means the entry does not match. A word found at the start of the label, or
// of a word inside it, beats a word found elsewhere in the label, which beats one found only in the
// hint or the keywords.
function scoreWord(label, words, rest, token) {
  if (label.startsWith(token)) {
    return 0
  }
  if (words.some((word) => word.startsWith(token))) {
    return 1
  }
  if (label.includes(token)) {
    return 2
  }
  return rest.includes(token) ? 3 : null
}

export function scoreEntry(entry, tokens) {
  const label = normalize(entry.label)
  const words = label.split(/[\s:·\-/]+/).filter(Boolean)
  const rest = normalize(`${entry.hint ?? ''} ${entry.keywords ?? ''}`)
  let total = 0
  for (const token of tokens) {
    const score = scoreWord(label, words, rest, token)
    if (score === null) {
      return null
    }
    total += score
  }
  return total
}

// The entries that match, best first; equal scores keep the order they were given in.
export function rankEntries(entries, query) {
  const tokens = tokenize(query)
  if (tokens.length === 0) {
    return entries
  }
  return entries
    .map((entry, index) => ({ entry, index, score: scoreEntry(entry, tokens) }))
    .filter((row) => row.score !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((row) => row.entry)
}
