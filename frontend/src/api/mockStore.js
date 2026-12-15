// Mock assignments for the dashboard when it runs with VITE_USE_MOCK=true. The assignment screens, the
// course list and the submit tab all read and write this one list, so a change made on one screen (an
// assignment saved, a question added, a deadline moved) is seen on the others, as it is on the API. The
// shapes are the API's (snake_case).
export const mockAssignments = [
  {
    id: 'assignment-1',
    course_id: 'course-1',
    title: 'Dasar Algoritma',
    description: 'Buat program Python untuk menyelesaikan soal algoritma dasar.',
    deadline_at: '2026-10-12T23:59:00+07:00',
    late_until_at: '2026-10-13T23:59:00+07:00',
    question_count: 1,
  },
  {
    id: 'assignment-2',
    course_id: 'course-1',
    title: 'Struktur Data',
    description: 'Implementasikan struktur data yang diminta menggunakan Python.',
    deadline_at: '2026-10-19T23:59:00+07:00',
    late_until_at: '2026-10-20T23:59:00+07:00',
    question_count: 2,
  },
  {
    id: 'assignment-3',
    course_id: 'course-1',
    title: 'Hitung Kata (JavaScript)',
    description: 'Buat program JavaScript yang menghitung kata dari stdin.',
    deadline_at: '2026-10-26T23:59:00+07:00',
    late_until_at: '2026-10-27T23:59:00+07:00',
    question_count: 1,
  },
  {
    id: 'assignment-4',
    course_id: 'course-1',
    title: 'Hitung Kata (TypeScript)',
    description: 'Buat program TypeScript yang menghitung kata dari stdin.',
    deadline_at: '2026-11-02T23:59:00+07:00',
    late_until_at: '2026-11-03T23:59:00+07:00',
    question_count: 1,
  },
]

export function findMockAssignment(assignmentId) {
  return mockAssignments.find((assignment) => String(assignment.id) === String(assignmentId))
}

// The next id in the assignment-N pattern, after the highest one in use.
export function nextMockAssignmentId() {
  const highest = mockAssignments.reduce((max, assignment) => {
    const match = /^assignment-(\d+)$/.exec(String(assignment.id))
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  return `assignment-${highest + 1}`
}

export function addMockAssignment(assignment) {
  mockAssignments.push(assignment)
  return assignment
}

// Changes the given fields of an assignment and returns it, or undefined when there is none.
export function updateMockAssignment(assignmentId, changes) {
  const existing = findMockAssignment(assignmentId)
  if (existing) {
    Object.assign(existing, changes)
  }
  return existing
}

export function removeMockAssignment(assignmentId) {
  const index = mockAssignments.findIndex(
    (assignment) => String(assignment.id) === String(assignmentId),
  )
  if (index >= 0) {
    mockAssignments.splice(index, 1)
  }
}

// Keeps question_count in step with the questions of an assignment (questions.js adds and removes them).
export function changeMockQuestionCount(assignmentId, delta) {
  const assignment = findMockAssignment(assignmentId)
  if (assignment) {
    assignment.question_count = Math.max(0, assignment.question_count + delta)
  }
}
