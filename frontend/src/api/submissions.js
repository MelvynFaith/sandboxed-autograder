import { apiRequest, throwApiError, throwMockApiError } from './client.js'
import { languages, readLanguages } from './languages.js'
import { findMockAssignment } from './mockStore.js'
import { findMockQuestion } from './questions.js'
import { recordMockSubmission } from './submissionHistory.js'

export const MAX_FILE_SIZE = 256 * 1024

function readSubmissionResponse(payload) {
  if (
    (typeof payload?.id !== 'string' && typeof payload?.id !== 'number') ||
    (typeof payload?.status !== 'string' && typeof payload?.status !== 'number') ||
    !['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'].includes(payload.status) ||
    typeof payload?.submitted_at !== 'string'
  ) {
    throw new Error('Respons unggah tidak sesuai format yang diharapkan.')
  }

  return {
    id: String(payload.id),
    status: payload.status,
    isLate: payload.is_late === true,
    submittedAt: payload.submitted_at,
  }
}

// The mock makes the same checks as the API (language, extension, deadline) with the same messages, so the
// refusals can be seen without a server.
async function mockSubmit(assignmentId, questionId, language, file) {
  const question = findMockQuestion(questionId)
  const assignment = findMockAssignment(assignmentId)
  if (!question || !assignment || String(question.assignment_id) !== String(assignmentId)) {
    await throwMockApiError('not_found', 'Soal tidak ditemukan.', 404)
  }

  const allowed = readLanguages(question.languages)
  if (language && !allowed.includes(language)) {
    await throwMockApiError(
      'language_not_allowed',
      'Bahasa itu tidak dipakai untuk soal ini; pilih salah satu bahasa soal.',
      400,
    )
  }
  if (!language && allowed.length > 1) {
    await throwMockApiError('language_required', 'Pilih bahasa pemrograman untuk berkas ini.', 400)
  }
  const chosen = language || allowed[0]
  const extension = languages[chosen].extension
  const dot = file.name.lastIndexOf('.')
  if (dot < 0 || file.name.slice(dot).toLowerCase() !== extension) {
    await throwMockApiError(
      'invalid_file',
      `Berkas submission harus memiliki ekstensi ${extension} untuk assignment ini.`,
      400,
    )
  }

  const now = Date.now()
  const deadline = assignment.deadline_at ? Date.parse(assignment.deadline_at) : null
  const lateUntil = assignment.late_until_at ? Date.parse(assignment.late_until_at) : null
  const isLate = deadline !== null && now > deadline
  if (isLate && (lateUntil === null || now > lateUntil)) {
    await throwMockApiError('deadline_passed', 'Batas akhir pengumpulan sudah lewat.', 409)
  }

  const submission = {
    id: `mock-submission-${now}`,
    assignment_id: String(assignment.id),
    assignment_title: assignment.title,
    status: 'QUEUED',
    is_late: isLate,
    submitted_at: new Date(now).toISOString(),
    language: chosen,
  }
  recordMockSubmission(submission)
  return readSubmissionResponse({
    id: submission.id,
    status: submission.status,
    is_late: submission.is_late,
    submitted_at: submission.submitted_at,
  })
}

// The language is the one the student chose from the question's languages; the server checks that the
// file has its extension.
export async function submitSubmission(assignmentId, questionId, language, file) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return mockSubmit(assignmentId, questionId, language, file)
  }

  const body = new FormData()
  body.append('assignment_id', String(assignmentId))
  body.append('question_id', String(questionId))
  body.append('language', language)
  body.append('file', file)

  const response = await apiRequest('/submissions', {
    method: 'POST',
    body,
  })
  if (!response.ok) {
    await throwApiError(
      response,
      `Gagal mengunggah kode (${response.status}). Silakan coba lagi.`,
      {
        409: 'Submission ditolak karena batas waktu pengumpulan telah lewat.',
        413: 'Ukuran berkas melebihi batas maksimum 256 KB.',
        429: (failedResponse) => {
          const retryAfter = failedResponse.headers?.get('Retry-After')
          return retryAfter && /^\d+$/.test(retryAfter)
            ? `Terlalu sering mengunggah. Coba lagi dalam ${retryAfter} detik.`
            : 'Terlalu sering mengunggah. Silakan tunggu sebelum mencoba lagi.'
        },
      },
    )
  }

  return readSubmissionResponse(await response.json())
}
