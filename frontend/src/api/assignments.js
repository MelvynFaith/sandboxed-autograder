import { readCodeRules } from './codeRules.js'
import { readLanguage } from './languages.js'
import { apiRequest, throwApiError } from './client.js'

const mockAssignments = [
  {
    id: 'assignment-1',
    course_id: 'course-1',
    title: 'Dasar Algoritma',
    description: 'Buat program Python untuk menyelesaikan soal algoritma dasar.',
    deadline_at: '2026-10-12T23:59:00+07:00',
    late_until_at: '2026-10-13T23:59:00+07:00',
    code_rules: { constructs: [], names: [] },
    language: 'python',
  },
  {
    id: 'assignment-2',
    course_id: 'course-1',
    title: 'Struktur Data',
    description: 'Implementasikan struktur data yang diminta menggunakan Python.',
    deadline_at: '2026-10-19T23:59:00+07:00',
    late_until_at: '2026-10-20T23:59:00+07:00',
    code_rules: { constructs: ['for', 'while'], names: ['sorted'] },
    language: 'python',
  },
  {
    id: 'assignment-3',
    course_id: 'course-1',
    title: 'Hitung Kata (JavaScript)',
    description: 'Buat program JavaScript yang menghitung kata dari stdin.',
    deadline_at: '2026-10-26T23:59:00+07:00',
    late_until_at: '2026-10-27T23:59:00+07:00',
    code_rules: { constructs: [], names: [] },
    language: 'javascript',
  },
  {
    id: 'assignment-4',
    course_id: 'course-1',
    title: 'Hitung Kata (TypeScript)',
    description: 'Buat program TypeScript yang menghitung kata dari stdin.',
    deadline_at: '2026-11-02T23:59:00+07:00',
    late_until_at: '2026-11-03T23:59:00+07:00',
    code_rules: { constructs: [], names: [] },
    language: 'typescript',
  },
]

function readAssignmentsResponse(payload) {
  const assignments = Array.isArray(payload) ? payload : payload?.items
  if (
    !Array.isArray(assignments) ||
    assignments.some(
      (assignment) =>
        !assignment ||
        typeof assignment !== 'object' ||
        (typeof assignment.id !== 'string' && typeof assignment.id !== 'number') ||
        (typeof assignment.course_id !== 'string' &&
          typeof assignment.course_id !== 'number') ||
        typeof assignment.title !== 'string' ||
        typeof assignment.description !== 'string' ||
        typeof assignment.deadline_at !== 'string' ||
        !Number.isFinite(Date.parse(assignment.deadline_at)) ||
        typeof assignment.late_until_at !== 'string' ||
        !Number.isFinite(Date.parse(assignment.late_until_at)),
    )
  ) {
    throw new Error('Respons daftar assignment tidak sesuai format yang diharapkan.')
  }

  return assignments.map((assignment) => ({
    id: String(assignment.id),
    courseId: String(assignment.course_id),
    title: assignment.title,
    description: assignment.description,
    deadlineAt: assignment.deadline_at,
    lateUntilAt: assignment.late_until_at,
    codeRules: readCodeRules(assignment.code_rules),
    language: readLanguage(assignment.language),
  }))
}

export async function getAssignments({ courseId } = {}) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    const assignments = readAssignmentsResponse(mockAssignments)
    return courseId
      ? assignments.filter((assignment) => assignment.courseId === String(courseId))
      : assignments
  }

  const query = '?page=1&page_size=50'
  const path = courseId
    ? `/courses/${encodeURIComponent(courseId)}/assignments${query}`
    : `/assignments${query}`
  const response = await apiRequest(path)
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat assignment (${response.status}).`)
  }

  return readAssignmentsResponse(await response.json())
}

// One assignment, for its problem page. The API answers 404 to a student who is not enrolled in
// its Course (NFR-10).
export async function getAssignment(assignmentId) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    const assignment = readAssignmentsResponse(mockAssignments).find(
      (item) => item.id === String(assignmentId),
    )
    if (!assignment) {
      throw new Error('Assignment tidak ditemukan.')
    }
    return assignment
  }

  const response = await apiRequest(`/assignments/${encodeURIComponent(assignmentId)}`)
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat assignment (${response.status}).`, {
      404: 'Assignment tidak ditemukan.',
    })
  }

  const payload = await response.json()
  try {
    return readAssignmentsResponse([payload])[0]
  } catch {
    throw new Error('Respons assignment tidak sesuai format yang diharapkan.')
  }
}
