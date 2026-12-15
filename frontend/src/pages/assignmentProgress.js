// What a student's submissions say about one assignment. The submissions arrive newest first (as the API
// lists them). The grade of an assignment is the sum of the best grade of each question (the rule the
// lecturer sees on the questions tab), counted over graded submissions only: a queued or failed one has
// no grade, and a question nobody answered adds nothing yet.
export function summarizeSubmissions(items, questionCount) {
  const best = new Map()
  for (const item of items) {
    if (item.status !== 'COMPLETED' || item.totalScore == null || item.maxScore == null) {
      continue
    }
    const key = item.questionPosition ?? 'only'
    const held = best.get(key)
    if (!held || item.totalScore > held.score) {
      best.set(key, { score: item.totalScore, max: item.maxScore })
    }
  }
  let earned = 0
  let max = 0
  for (const { score, max: questionMax } of best.values()) {
    earned += score
    max += questionMax
  }
  const answered = best.size
  const questions = Math.max(questionCount || 0, answered)
  return {
    latest: items[0] ?? null,
    earned,
    max,
    answered,
    questions,
    // Every question graded and every point earned: nothing left to do here.
    complete: questions > 0 && answered === questions && earned === max,
  }
}

// An assignment still asks something of the student while it accepts submissions and is not done.
export function needsWork(windowState, summary) {
  return windowState !== 'closed' && !summary?.complete
}

// Soonest deadline first; an assignment without a deadline (practice, pre-test) goes last.
export function byDeadline(a, b) {
  const first = a.deadlineAt ? Date.parse(a.deadlineAt) : Infinity
  const second = b.deadlineAt ? Date.parse(b.deadlineAt) : Infinity
  return first - second
}
