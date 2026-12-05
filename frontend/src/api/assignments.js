import { hasValidSchedule, readSchedule } from './assignmentSchedule.js'
import { apiRequest, throwApiError } from './client.js'
import { findMockAssignment, mockAssignments } from './mockStore.js'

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
        !hasValidSchedule(assignment),
    )
  ) {
    throw new Error('Respons daftar assignment tidak sesuai format yang diharapkan.')
  }

  return assignments.map((assignment) => ({
    id: String(assignment.id),
    courseId: String(assignment.course_id),
    title: assignment.title,
    description: assignment.description,
    ...readSchedule(assignment),
    questionCount: Number.isInteger(assignment.question_count) ? assignment.question_count : 0,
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
    const assignment = findMockAssignment(assignmentId)
    if (!assignment) {
      throw new Error('Assignment tidak ditemukan.')
    }
    return readAssignmentsResponse([assignment])[0]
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
