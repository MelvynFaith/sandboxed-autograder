import { describe, expect, it } from 'vitest'
import { hasValidSchedule, readSchedule } from './assignmentSchedule.js'

const t0 = '2026-12-01T00:00:00Z'
const t1 = '2026-12-02T00:00:00Z'

describe('assignment schedule', () => {
  it('reads a payload without a kind as a graded assignment', () => {
    const payload = { deadline_at: t0, late_until_at: t1 }
    expect(hasValidSchedule(payload)).toBe(true)
    expect(readSchedule(payload)).toEqual({
      kind: 'GRADED',
      deadlineAt: t0,
      lateUntilAt: t1,
      maxAttempts: null,
    })
  })

  it('accepts practice assignments and pre-tests that are always open', () => {
    expect(hasValidSchedule({ kind: 'PRACTICE', deadline_at: null, late_until_at: null })).toBe(true)
    expect(readSchedule({ kind: 'PRETEST', deadline_at: null, late_until_at: null, max_attempts: 2 }))
      .toEqual({ kind: 'PRETEST', deadlineAt: null, lateUntilAt: null, maxAttempts: 2 })
  })

  it('refuses what the page cannot show', () => {
    for (const payload of [
      { kind: 'GRADED', deadline_at: null, late_until_at: null },
      { kind: 'PRACTICE', deadline_at: t0, late_until_at: null },
      { kind: 'PRACTICE', deadline_at: null, late_until_at: t1 },
      { kind: 'EXAM', deadline_at: t0, late_until_at: t1 },
      { kind: 'GRADED', deadline_at: 'tomorrow', late_until_at: t1 },
      { kind: 'GRADED', deadline_at: t0, late_until_at: 5 },
    ]) {
      expect(hasValidSchedule(payload)).toBe(false)
    }
  })
})
