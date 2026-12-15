import { describe, expect, it } from 'vitest'
import { byDeadline, needsWork, summarizeSubmissions } from './assignmentProgress.js'

const done = (position, score, max, extra = {}) => ({
  status: 'COMPLETED',
  questionPosition: position,
  totalScore: score,
  maxScore: max,
  ...extra,
})

describe('summarizeSubmissions', () => {
  it('sums the best graded submission of each question', () => {
    const summary = summarizeSubmissions(
      [done(1, 2, 5), done(2, 3, 3), done(1, 5, 5), done(1, 1, 5)],
      2,
    )

    expect(summary).toMatchObject({ earned: 8, max: 8, answered: 2, questions: 2, complete: true })
  })

  it('counts only graded submissions and says how many questions are still open', () => {
    const summary = summarizeSubmissions(
      [
        { status: 'RUNNING', questionPosition: 3, totalScore: null, maxScore: null },
        { status: 'FAILED', questionPosition: 2, totalScore: null, maxScore: null },
        done(1, 4, 5),
      ],
      3,
    )

    expect(summary).toMatchObject({ earned: 4, max: 5, answered: 1, questions: 3, complete: false })
    expect(summary.latest.status).toBe('RUNNING')
  })

  it('is not complete while a point is missing, and reads an answer without a question as the only one', () => {
    expect(summarizeSubmissions([done(1, 4, 5)], 1).complete).toBe(false)
    expect(summarizeSubmissions([done(null, 5, 5)], 1)).toMatchObject({ earned: 5, answered: 1, complete: true })
  })

  it('handles no submissions and an unknown question count', () => {
    expect(summarizeSubmissions([], 2)).toMatchObject({
      latest: null,
      earned: 0,
      max: 0,
      answered: 0,
      questions: 2,
      complete: false,
    })
    expect(summarizeSubmissions([done(1, 1, 1), done(2, 1, 1)], 0).questions).toBe(2)
    expect(summarizeSubmissions([], 0).complete).toBe(false)
  })
})

describe('needsWork', () => {
  it('is false once the assignment is closed or complete', () => {
    expect(needsWork('open', null)).toBe(true)
    expect(needsWork('late', { complete: false })).toBe(true)
    expect(needsWork('open', { complete: true })).toBe(false)
    expect(needsWork('closed', null)).toBe(false)
  })
})

describe('byDeadline', () => {
  it('puts the soonest first and an assignment without a deadline last', () => {
    const list = [
      { id: 'none', deadlineAt: null },
      { id: 'late', deadlineAt: '2026-11-01T00:00:00Z' },
      { id: 'soon', deadlineAt: '2026-10-01T00:00:00Z' },
    ]

    expect(list.sort(byDeadline).map((entry) => entry.id)).toEqual(['soon', 'late', 'none'])
  })
})
