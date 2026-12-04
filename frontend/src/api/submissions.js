import { apiRequest, throwApiError } from './client.js'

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

// The language is the one the student chose from the question's languages; the server checks that the
// file has its extension.
export async function submitSubmission(assignmentId, questionId, language, file) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return readSubmissionResponse({
      id: `mock-submission-${Date.now()}`,
      status: 'QUEUED',
      is_late: false,
      submitted_at: new Date().toISOString(),
    })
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
