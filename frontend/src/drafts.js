import { MAX_FILE_SIZE } from './api/submissions.js'

// Code a student has typed but not sent, kept in this browser so that a tab change, a reload or an
// expired sign-in does not lose it. One draft per user, assignment, question and language, so a
// shared computer never shows one student's code to the next. Nothing here goes to the server.
const PREFIX = 'draft:'
const MAX_DRAFTS = 40
const MAX_AGE_MS = 30 * 24 * 3_600_000

export function draftKey(userId, assignmentId, questionId, language) {
  return `${PREFIX}${userId}:${assignmentId}:${questionId}:${language}`
}

function draftKeys() {
  const keys = []
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (key?.startsWith(PREFIX)) {
      keys.push(key)
    }
  }
  return keys
}

function parse(raw) {
  try {
    const entry = JSON.parse(raw)
    if (typeof entry?.code === 'string' && Number.isFinite(entry.savedAt)) {
      return entry
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error
    }
  }
  return null
}

export function readDraft(key) {
  try {
    const entry = parse(localStorage.getItem(key))
    return entry && Date.now() - entry.savedAt <= MAX_AGE_MS ? entry.code : ''
  } catch {
    // Storage can be blocked (private mode, policy): the editor then simply starts empty.
    return ''
  }
}

// Drops drafts that are unreadable or older than the age limit, then the oldest beyond the count limit.
function prune(keep = MAX_DRAFTS) {
  const now = Date.now()
  const live = []
  for (const key of draftKeys()) {
    const entry = parse(localStorage.getItem(key))
    if (!entry || now - entry.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(key)
    } else {
      live.push({ key, savedAt: entry.savedAt })
    }
  }
  live.sort((a, b) => b.savedAt - a.savedAt)
  for (const { key } of live.slice(keep)) {
    localStorage.removeItem(key)
  }
}

// Saves the code, or forgets the draft when the code is blank. Code over the upload limit is not kept
// (it could not be sent anyway). Returns false when the browser would not store it.
export function saveDraft(key, code) {
  try {
    if (!code.trim()) {
      localStorage.removeItem(key)
      return true
    }
    if (new TextEncoder().encode(code).length > MAX_FILE_SIZE) {
      return false
    }
    const entry = JSON.stringify({ code, savedAt: Date.now() })
    try {
      localStorage.setItem(key, entry)
    } catch {
      // Full: make room by dropping the oldest half of the drafts, then try once more.
      prune(Math.floor(MAX_DRAFTS / 2))
      localStorage.setItem(key, entry)
    }
    prune()
    return true
  } catch {
    return false
  }
}

export function clearDrafts() {
  try {
    for (const key of draftKeys()) {
      localStorage.removeItem(key)
    }
  } catch {
    // Nothing stored that could be cleared.
  }
}
