// What an assignment is for and when it takes submissions, as the API sends it. Only a GRADED
// assignment counts toward the grade. A PRACTICE assignment (latihan) takes any number of attempts and
// a PRETEST takes at most `max_attempts`; either may have no deadline, which means it is always open.
export const assignmentKinds = ['GRADED', 'PRACTICE', 'PRETEST']

export const kindLabels = {
  GRADED: 'Dinilai',
  PRACTICE: 'Latihan',
  PRETEST: 'Pre-test',
}

function isTime(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

// True when the payload has a known kind (a missing one reads as GRADED) and its deadlines are both
// a time or both null. The server enforces the rest; this only refuses what the page cannot show.
export function hasValidSchedule(payload) {
  const kind = payload.kind ?? 'GRADED'
  const deadline = payload.deadline_at ?? null
  const lateUntil = payload.late_until_at ?? null
  if (!assignmentKinds.includes(kind)) {
    return false
  }
  if (deadline === null || lateUntil === null) {
    return deadline === null && lateUntil === null && kind !== 'GRADED'
  }
  return isTime(deadline) && isTime(lateUntil)
}

export function readSchedule(payload) {
  return {
    kind: payload.kind ?? 'GRADED',
    deadlineAt: payload.deadline_at ?? null,
    lateUntilAt: payload.late_until_at ?? null,
    maxAttempts: payload.max_attempts ?? null,
  }
}
