import { hasValidSchedule, readSchedule } from './assignmentSchedule.js'
import { apiRequest, throwApiError } from './client.js'

function isIdentifier(value) {
  return typeof value === 'string' || typeof value === 'number'
}

function readAssignment(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !isIdentifier(payload.id) ||
    (typeof payload.course_id !== 'string' && typeof payload.course_id !== 'number') ||
    typeof payload.title !== 'string' ||
    typeof payload.description !== 'string' ||
    !hasValidSchedule(payload)
  ) {
    throw new Error('Respons assignment tidak sesuai format yang diharapkan.')
  }

  return {
    id: String(payload.id),
    courseId: String(payload.course_id),
    title: payload.title,
    description: payload.description,
    ...readSchedule(payload),
    questionCount: Number.isInteger(payload.question_count) ? payload.question_count : 0,
  }
}

// The body carries the assignment fields and the first question's languages, code rules and
// resource limits: the API creates both in one transaction (SRS 7.1) and rejects a body without
// `resource_limit`. Later questions are added through questions.js.
export async function createLecturerAssignment(courseId, assignment, resourceLimit) {
  let payload

  if (import.meta.env.VITE_USE_MOCK === 'true') {
    payload = {
      id: 'assignment-created-1',
      course_id: courseId,
      ...assignment,
    }
  } else {
    const response = await apiRequest(
      `/courses/${encodeURIComponent(courseId)}/assignments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...assignment, resource_limit: resourceLimit }),
      },
    )
    if (!response.ok) {
      await throwApiError(response, `Gagal membuat assignment (${response.status}).`)
    }
    payload = await response.json()
  }

  return readAssignment(payload)
}

// The body holds only the assignment fields. The API rejects languages and code_rules here (they
// belong to a question) and rejects unknown fields such as `course_id`.
export async function updateLecturerAssignment(assignmentId, assignment) {
  let payload
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    payload = { id: assignmentId, course_id: 'course-1', ...assignment }
  } else {
    const response = await apiRequest(`/assignments/${encodeURIComponent(assignmentId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(assignment),
    })
    if (!response.ok) {
      await throwApiError(response, `Gagal memperbarui assignment (${response.status}).`)
    }
    payload = await response.json()
  }
  return readAssignment(payload)
}

export async function deleteLecturerAssignment(assignmentId) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return
  }
  const response = await apiRequest(`/assignments/${encodeURIComponent(assignmentId)}`, {
    method: 'DELETE',
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal menghapus assignment (${response.status}).`)
  }
}
