import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportAssignmentYaml, getQuestionImportTemplate, importAssignmentYaml } from './assignmentYaml.js'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 'yaml-token')
  vi.stubEnv('VITE_USE_MOCK', 'false')
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const document = 'schema_version: 3\nquestions: []\n'

describe('assignment YAML API', () => {
  it('downloads the YAML of an assignment from its export endpoint', async () => {
    const blob = new Blob(['schema_version: 3\n'])
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'Content-Disposition': 'attachment; filename="questions-assignment-7.yaml"' }),
      blob: async () => blob,
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(exportAssignmentYaml('7')).resolves.toEqual({ blob, filename: 'questions-assignment-7.yaml' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/assignments/7/questions/export',
      expect.objectContaining({ headers: expect.any(Headers) }),
    )
    expect(fetchMock.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer yaml-token')
  })

  it('falls back to a file name when the server sends none', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      blob: async () => new Blob(['x']),
    }))
    await expect(exportAssignmentYaml('7')).resolves.toMatchObject({ filename: 'questions-assignment-7.yaml' })
  })

  it('shows the message of a failed export', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: 'not_found', message: 'Assignment tidak ditemukan.' } }),
    }))
    await expect(exportAssignmentYaml('7')).rejects.toThrow('Assignment tidak ditemukan.')
  })

  it('reads the example file as text, with its name', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'Content-Disposition': 'attachment; filename="template-soal.yaml"' }),
      text: async () => '# contoh\nschema_version: 3\n',
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(getQuestionImportTemplate()).resolves.toEqual({
      text: '# contoh\nschema_version: 3\n',
      filename: 'template-soal.yaml',
    })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/question-import-template')
  })

  it('posts YAML to the assignment import endpoint and reads the result per question', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        questions_created: 1,
        questions_updated: 1,
        questions: [
          { question: 'A', action: 'created', test_cases_created: 3, test_cases_updated: 0 },
          { question: 'B', action: 'updated', test_cases_created: 0, test_cases_updated: 2 },
        ],
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(importAssignmentYaml('assignment/1', document)).resolves.toEqual({
      questionsCreated: 1,
      questionsUpdated: 1,
      questions: [
        { question: 'A', action: 'created', testCasesCreated: 3, testCasesUpdated: 0 },
        { question: 'B', action: 'updated', testCasesCreated: 0, testCasesUpdated: 2 },
      ],
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/assignments/assignment%2F1/questions/import',
      expect.objectContaining({ method: 'POST', headers: expect.any(Headers), body: document }),
    )
    expect(fetchMock.mock.calls[0][1].headers.get('Content-Type')).toBe('application/yaml')
    expect(fetchMock.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer yaml-token')
  })

  it('shows the backend message for a file it refuses, naming the entry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: { code: 'invalid_yaml', message: 'questions[1] ("B"): soal baru wajib punya resource_limit.' },
      }),
    }))
    await expect(importAssignmentYaml('7', document)).rejects.toThrow('questions[1] ("B")')
  })

  it('refuses an empty file without asking the server', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(importAssignmentYaml('7', '   ')).rejects.toThrow('Berkas YAML tidak boleh kosong.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an answer in another shape instead of reporting success', async () => {
    for (const payload of [
      { questions_created: -1, questions_updated: 0, questions: [] },
      { questions_created: 0, questions_updated: 0 },
      { questions_created: 1, questions_updated: 0, questions: [{ question: 'A', action: 'copied', test_cases_created: 0, test_cases_updated: 0 }] },
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => payload }))
      await expect(importAssignmentYaml('7', document)).rejects.toThrow(
        'Respons impor YAML tidak sesuai format yang diharapkan.',
      )
    }
  })
})
