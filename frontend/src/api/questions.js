import { readCodeRules } from './codeRules.js'
import { readLanguages } from './languages.js'
import { apiRequest, throwApiError, throwMockApiError } from './client.js'
import { changeMockQuestionCount } from './mockStore.js'

// A question is one problem of an assignment: its own statement, languages, code rules, resource
// limits and test cases. An assignment has one or more questions, in position order.
export const resourceLimitFields = [
  'cpu_time_ms',
  'memory_mb',
  'max_processes',
  'timeout_s',
  'max_output_bytes',
  'tmpfs_size_mb',
]

const mockQuestions = [
  {
    id: 1,
    assignment_id: 'assignment-1',
    position: 1,
    title: 'Dasar Algoritma',
    description: 'Buat program Python untuk menyelesaikan soal algoritma dasar.',
    languages: ['python'],
    code_rules: { constructs: [], names: [] },
    updated_at: '2026-10-01T00:00:00Z',
  },
  {
    id: 2,
    assignment_id: 'assignment-2',
    position: 1,
    title: 'Urutkan Data',
    description: 'Implementasikan pengurutan tanpa fungsi bawaan.',
    languages: ['python'],
    code_rules: { constructs: ['for', 'while'], names: ['sorted'] },
    updated_at: '2026-10-01T00:00:00Z',
  },
  {
    id: 3,
    assignment_id: 'assignment-2',
    position: 2,
    title: 'Cari Elemen',
    description: 'Cari indeks sebuah nilai dalam daftar terurut.',
    languages: ['python'],
    code_rules: { constructs: [], names: [] },
    updated_at: '2026-10-01T00:00:00Z',
  },
  {
    id: 4,
    assignment_id: 'assignment-3',
    position: 1,
    title: 'Hitung Kata (JavaScript)',
    description: 'Buat program JavaScript yang menghitung kata dari stdin.',
    languages: ['javascript'],
    code_rules: { constructs: [], names: [] },
    updated_at: '2026-10-01T00:00:00Z',
  },
  {
    id: 5,
    assignment_id: 'assignment-4',
    position: 1,
    title: 'Hitung Kata (TypeScript)',
    description: 'Buat program TypeScript yang menghitung kata dari stdin.',
    languages: ['typescript'],
    code_rules: { constructs: [], names: [] },
    updated_at: '2026-10-01T00:00:00Z',
  },
]
let nextMockQuestionId = 6

const mockLimits = {
  cpu_time_ms: 1000,
  memory_mb: 128,
  max_processes: 4,
  timeout_s: 5,
  max_output_bytes: 65536,
  tmpfs_size_mb: 64,
}

function isIdentifier(value) {
  return typeof value === 'string' || typeof value === 'number'
}

// The test case figures the API gives to the managers of an assignment (a student's list has none, and
// neither has the answer to a create or an update): how many test cases, how many of them hidden, and the
// highest score. Absent unless all three are whole numbers, so a screen shows them only when they are there.
function readFigures(payload) {
  const { test_case_count: count, hidden_test_case_count: hidden, max_score: maxScore } = payload
  return [count, hidden, maxScore].every((value) => Number.isInteger(value) && value >= 0)
    ? { count, hidden, maxScore }
    : undefined
}

export function readQuestion(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !isIdentifier(payload.id) ||
    !isIdentifier(payload.assignment_id) ||
    !Number.isInteger(payload.position) ||
    typeof payload.title !== 'string' ||
    typeof payload.description !== 'string'
  ) {
    throw new Error('Respons soal tidak sesuai format yang diharapkan.')
  }

  return {
    id: String(payload.id),
    assignmentId: String(payload.assignment_id),
    position: payload.position,
    title: payload.title,
    description: payload.description,
    languages: readLanguages(payload.languages),
    codeRules: readCodeRules(payload.code_rules),
    figures: readFigures(payload),
  }
}

// Every question of an assignment, in position order. Pages are read until the last one.
export async function getQuestions(assignmentId) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return mockQuestions
      .filter((question) => question.assignment_id === assignmentId)
      .map(readQuestion)
  }

  const results = []
  for (let page = 1; ; page += 1) {
    const response = await apiRequest(
      `/assignments/${encodeURIComponent(assignmentId)}/questions?page=${page}&page_size=50`,
    )
    if (!response.ok) {
      await throwApiError(response, `Gagal memuat soal (${response.status}).`, {
        404: 'Assignment tidak ditemukan.',
      })
    }

    const payload = await response.json()
    if (
      !payload ||
      !Array.isArray(payload.items) ||
      typeof payload.has_next !== 'boolean' ||
      payload.page !== page
    ) {
      throw new Error('Respons daftar soal tidak sesuai format yang diharapkan.')
    }
    results.push(...payload.items.map(readQuestion))
    if (!payload.has_next) {
      break
    }
  }
  return results
}

export function findMockQuestion(questionId) {
  return mockQuestions.find((entry) => String(entry.id) === String(questionId))
}

// Mock only: stores a question the way the API does (next id, next position) and keeps the count of
// its assignment in step.
export function addMockQuestion(assignmentId, question) {
  const stored = {
    id: nextMockQuestionId,
    assignment_id: String(assignmentId),
    position: mockQuestions.filter((entry) => String(entry.assignment_id) === String(assignmentId))
      .length + 1,
    ...question,
  }
  nextMockQuestionId += 1
  mockQuestions.push(stored)
  changeMockQuestionCount(assignmentId, 1)
  return stored
}

// `resourceLimit` is required: a question always has its limits (SRS 7.1).
export async function createQuestion(assignmentId, question, resourceLimit) {
  let payload
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    payload = addMockQuestion(assignmentId, question)
  } else {
    const response = await apiRequest(`/assignments/${encodeURIComponent(assignmentId)}/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...question, resource_limit: resourceLimit }),
    })
    if (!response.ok) {
      await throwApiError(response, `Gagal menambahkan soal (${response.status}).`, {
        400: 'Data soal tidak valid. Periksa judul, bahasa, dan aturan kode.',
      })
    }
    payload = await response.json()
  }
  return readQuestion(payload)
}

// Removing a language stops new submissions in it; submissions already made keep theirs.
export async function updateQuestion(questionId, question) {
  let payload
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    const existing = mockQuestions.find((entry) => String(entry.id) === String(questionId))
    if (!existing) {
      await throwMockApiError('not_found', 'Soal tidak ditemukan.', 404)
    }
    Object.assign(existing, question)
    payload = existing
  } else {
    const response = await apiRequest(`/questions/${encodeURIComponent(questionId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(question),
    })
    if (!response.ok) {
      await throwApiError(response, `Gagal memperbarui soal (${response.status}).`)
    }
    payload = await response.json()
  }
  return readQuestion(payload)
}

// What the server answers (409 last_question) when the only question of an assignment is deleted.
const LAST_QUESTION_MESSAGE =
  'Soal terakhir sebuah assignment tidak dapat dihapus. Tambahkan soal lain dulu, atau hapus assignment-nya.'

export async function deleteQuestion(questionId) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    const index = mockQuestions.findIndex((entry) => String(entry.id) === String(questionId))
    if (index >= 0) {
      const assignmentId = mockQuestions[index].assignment_id
      if (mockQuestions.filter((entry) => entry.assignment_id === assignmentId).length <= 1) {
        throw new Error(LAST_QUESTION_MESSAGE)
      }
      const [removed] = mockQuestions.splice(index, 1)
      changeMockQuestionCount(removed.assignment_id, -1)
    }
    return
  }
  const response = await apiRequest(`/questions/${encodeURIComponent(questionId)}`, {
    method: 'DELETE',
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal menghapus soal (${response.status}).`, {
      409: 'Soal ini tidak dapat dihapus sekarang.',
    })
  }
}

export async function getQuestionResourceLimit(questionId) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return { ...mockLimits }
  }
  const response = await apiRequest(`/questions/${encodeURIComponent(questionId)}/resource-limit`)
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat batas sumber daya (${response.status}).`)
  }
  const limits = await response.json()
  if (resourceLimitFields.some((name) => !Number.isFinite(limits?.[name]) || limits[name] <= 0)) {
    throw new Error('Respons batas sumber daya tidak sesuai format yang diharapkan.')
  }
  return limits
}

export async function updateQuestionResourceLimit(questionId, resourceLimit) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    Object.assign(mockLimits, resourceLimit)
    return { ...mockLimits }
  }
  const response = await apiRequest(`/questions/${encodeURIComponent(questionId)}/resource-limit`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(resourceLimit),
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal memperbarui batas sumber daya (${response.status}).`)
  }
  return response.json()
}
