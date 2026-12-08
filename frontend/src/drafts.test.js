import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDrafts, draftKey, readDraft, saveDraft } from './drafts.js'

const key = draftKey('u1', 'a1', 'q1', 'python')

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('drafts', () => {
  it('keeps a draft per user, assignment, question and language', () => {
    saveDraft(key, 'print(1)\n')

    expect(readDraft(key)).toBe('print(1)\n')
    expect(readDraft(draftKey('u2', 'a1', 'q1', 'python'))).toBe('')
    expect(readDraft(draftKey('u1', 'a2', 'q1', 'python'))).toBe('')
    expect(readDraft(draftKey('u1', 'a1', 'q2', 'python'))).toBe('')
    expect(readDraft(draftKey('u1', 'a1', 'q1', 'javascript'))).toBe('')
  })

  it('forgets the draft when the code becomes blank', () => {
    saveDraft(key, 'x = 1')
    saveDraft(key, '  \n')

    expect(localStorage.getItem(key)).toBeNull()
  })

  it('does not keep code over the upload limit', () => {
    expect(saveDraft(key, 'é'.repeat(131073))).toBe(false)
    expect(readDraft(key)).toBe('')
  })

  it('drops a draft older than 30 days and an unreadable one', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-01T00:00:00Z'))
    saveDraft(key, 'old')
    vi.setSystemTime(new Date('2026-11-01T00:00:00Z'))
    expect(readDraft(key)).toBe('')

    localStorage.setItem(key, '{not json')
    expect(readDraft(key)).toBe('')
    localStorage.setItem(key, JSON.stringify({ code: 5, savedAt: 'x' }))
    expect(readDraft(key)).toBe('')
  })

  it('keeps at most 40 drafts, dropping the oldest', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-01T00:00:00Z'))
    for (let index = 0; index < 45; index += 1) {
      vi.setSystemTime(new Date(Date.UTC(2026, 9, 1, 0, 0, index)))
      saveDraft(draftKey('u1', 'a1', `q${index}`, 'python'), `code ${index}`)
    }

    expect(readDraft(draftKey('u1', 'a1', 'q0', 'python'))).toBe('')
    expect(readDraft(draftKey('u1', 'a1', 'q4', 'python'))).toBe('')
    expect(readDraft(draftKey('u1', 'a1', 'q5', 'python'))).toBe('code 5')
    expect(readDraft(draftKey('u1', 'a1', 'q44', 'python'))).toBe('code 44')
  })

  it('makes room when the browser storage is full', () => {
    saveDraft(draftKey('u1', 'a1', 'old', 'python'), 'older')
    const original = Storage.prototype.setItem
    let first = true
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(name, value) {
      if (first && name === key) {
        first = false
        throw new DOMException('full', 'QuotaExceededError')
      }
      return original.call(this, name, value)
    })

    expect(saveDraft(key, 'new code')).toBe(true)
    expect(readDraft(key)).toBe('new code')
  })

  it('reports false when the storage refuses twice, and reads empty when it is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(saveDraft(key, 'code')).toBe(false)

    vi.restoreAllMocks()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(readDraft(key)).toBe('')
    expect(() => clearDrafts()).not.toThrow()
  })

  it('clears every draft and nothing else', () => {
    saveDraft(key, 'a')
    saveDraft(draftKey('u2', 'a9', 'q9', 'python'), 'b')
    localStorage.setItem('token', 'keep')

    clearDrafts()

    expect(readDraft(key)).toBe('')
    expect(localStorage.getItem('token')).toBe('keep')
    expect(localStorage.length).toBe(1)
  })
})
