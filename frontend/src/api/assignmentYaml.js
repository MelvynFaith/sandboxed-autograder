import { apiRequest, throwApiError, throwMockApiError } from './client.js'

// The YAML file of a whole assignment (SRS 7.3, schema_version 3): every question with its limits and
// test cases. The server is the one source of the example file, so the template a lecturer downloads is
// always one the import accepts.

const mockDocument = `schema_version: 3
assignment: Demo assignment
questions:
  - question: Demo question
    description: Cetak hasil.
    languages: [python]
    resource_limit: {cpu_time_ms: 1000, memory_mb: 64, tmpfs_size_mb: 32, max_processes: 4, timeout_s: 5, max_output_bytes: 1048576}
    test_cases: []
`

function filenameOf(response, fallback) {
  const disposition = response.headers.get('Content-Disposition') ?? ''
  return /filename="([^"]+)"/i.exec(disposition)?.[1] || fallback
}

export async function exportAssignmentYaml(assignmentId) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return {
      blob: new Blob([mockDocument], { type: 'application/yaml;charset=utf-8' }),
      filename: `questions-assignment-${assignmentId}.yaml`,
    }
  }
  const response = await apiRequest(`/assignments/${encodeURIComponent(assignmentId)}/questions/export`)
  if (!response.ok) {
    await throwApiError(response, `Gagal mengekspor YAML (${response.status}).`)
  }
  return {
    blob: await response.blob(),
    filename: filenameOf(response, `questions-assignment-${assignmentId}.yaml`),
  }
}

// The example file, as text to show and as a Blob to download.
export async function getQuestionImportTemplate() {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return { text: mockDocument, filename: 'template-soal.yaml' }
  }
  const response = await apiRequest('/question-import-template')
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat contoh berkas (${response.status}).`)
  }
  return { text: await response.text(), filename: filenameOf(response, 'template-soal.yaml') }
}

const actions = new Set(['created', 'updated', 'unchanged'])

function isCount(value) {
  return Number.isInteger(value) && value >= 0
}

function readQuestionResult(entry) {
  if (
    !entry ||
    typeof entry.question !== 'string' ||
    !actions.has(entry.action) ||
    !isCount(entry.test_cases_created) ||
    !isCount(entry.test_cases_updated)
  ) {
    throw new Error('Respons impor YAML tidak sesuai format yang diharapkan.')
  }
  return {
    question: entry.question,
    action: entry.action,
    testCasesCreated: entry.test_cases_created,
    testCasesUpdated: entry.test_cases_updated,
  }
}

export async function importAssignmentYaml(assignmentId, document) {
  if (typeof document !== 'string' || !document.trim()) {
    await throwMockApiError('invalid_yaml', 'Berkas YAML tidak boleh kosong.')
  }
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    if (!/^\s*schema_version:\s*3\s*$/m.test(document) || !/^\s*questions\s*:/m.test(document)) {
      await throwMockApiError('invalid_yaml', 'YAML harus memuat schema_version: 3 dan questions.')
    }
    const created = document.match(/^\s*-\s+question\s*:/gm)?.length ?? 0
    return { questionsCreated: created, questionsUpdated: 0, questions: [] }
  }

  const response = await apiRequest(`/assignments/${encodeURIComponent(assignmentId)}/questions/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/yaml' },
    body: document,
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal mengimpor YAML (${response.status}).`)
  }
  const payload = await response.json()
  if (
    !payload ||
    !isCount(payload.questions_created) ||
    !isCount(payload.questions_updated) ||
    !Array.isArray(payload.questions)
  ) {
    throw new Error('Respons impor YAML tidak sesuai format yang diharapkan.')
  }
  return {
    questionsCreated: payload.questions_created,
    questionsUpdated: payload.questions_updated,
    questions: payload.questions.map(readQuestionResult),
  }
}
