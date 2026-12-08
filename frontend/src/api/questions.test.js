import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createQuestion,
  deleteQuestion,
  getQuestionResourceLimit,
  getQuestions,
  updateQuestion,
  updateQuestionResourceLimit,
} from './questions.js'

beforeEach(() => {
  localStorage.setItem('token', 'lecturer-token')
  vi.stubEnv('VITE_USE_MOCK', 'false')
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const questionPayload = {
  id: 8,
  assignment_id: 4,
  position: 1,
  title: 'Jumlah',
  description: 'Jumlahkan dua bilangan.',
  languages: ['python'],
  code_rules: { constructs: ['for'], names: ['sum'] },
  updated_at: '2026-10-05T00:00:00Z',
}

const resourceLimit = {
  cpu_time_ms: 1000,
  memory_mb: 64,
  max_processes: 4,
  timeout_s: 5,
  max_output_bytes: 1048576,
  tmpfs_size_mb: 32,
}

describe('getQuestions', () => {
  it('reads every page of questions in position order', async () => {
    const second = { ...questionPayload, id: 9, position: 2, title: 'Rata-rata' }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [questionPayload], page: 1, page_size: 50, has_next: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [second], page: 2, page_size: 50, has_next: false }),
      })
    vi.stubGlobal('fetch', fetchMock)

    const questions = await getQuestions('4')

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/assignments/4/questions?page=1&page_size=50',
      '/api/v1/assignments/4/questions?page=2&page_size=50',
    ])
    expect(questions).toEqual([
      {
        id: '8',
        assignmentId: '4',
        position: 1,
        title: 'Jumlah',
        description: 'Jumlahkan dua bilangan.',
        languages: ['python'],
        codeRules: { constructs: ['for'], names: ['sum'] },
      },
      {
        id: '9',
        assignmentId: '4',
        position: 2,
        title: 'Rata-rata',
        description: 'Jumlahkan dua bilangan.',
        languages: ['python'],
        codeRules: { constructs: ['for'], names: ['sum'] },
      },
    ])
  })

  it('reads the test case figures a manager is given, and none when they are not all there', async () => {
    const withFigures = { ...questionPayload, test_case_count: 3, hidden_test_case_count: 1, max_score: 12 }
    const partial = { ...questionPayload, id: 9, position: 2, test_case_count: 3, max_score: 12 }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ items: [withFigures, partial], page: 1, page_size: 50, has_next: false }),
    }))

    const [first, second] = await getQuestions('4')

    expect(first.figures).toEqual({ count: 3, hidden: 1, maxScore: 12 })
    expect(second.figures).toBeUndefined()
  })

  it('rejects a page that does not match the request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], page: 3, page_size: 50, has_next: false }),
    }))

    await expect(getQuestions('4')).rejects.toThrow('tidak sesuai format')
  })
})

describe('question writes', () => {
  it('creates a question with its resource limit in the same body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => questionPayload })
    vi.stubGlobal('fetch', fetchMock)

    const question = {
      title: 'Jumlah',
      description: 'Jumlahkan dua bilangan.',
      languages: ['python'],
      code_rules: { constructs: ['for'], names: ['sum'] },
    }
    await expect(createQuestion('4', question, resourceLimit)).resolves.toMatchObject({ id: '8' })

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/assignments/4/questions')
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({ ...question, resource_limit: resourceLimit })
  })

  it('puts only the question fields, and a removed language is an ordinary update', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => questionPayload })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...questionPayload, languages: ['python'] }),
      })
    vi.stubGlobal('fetch', fetchMock)

    const fields = {
      title: 'Jumlah',
      description: 'Jumlahkan dua bilangan.',
      languages: ['python', 'javascript'],
      code_rules: { constructs: [], names: [] },
    }
    await updateQuestion('8', fields)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/questions/8')
    expect(fetchMock.mock.calls[0][1].method).toBe('PUT')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(fields)

    // Removing javascript after submissions exist is accepted; the answer lists the languages left.
    await expect(updateQuestion('8', { ...fields, languages: ['python'] })).resolves.toMatchObject({
      languages: ['python'],
    })
  })

  it('deletes a question with DELETE', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 })
    vi.stubGlobal('fetch', fetchMock)

    await expect(deleteQuestion('8')).resolves.toBeUndefined()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/questions/8')
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE')
  })

  it('passes on the server message when the last question is refused', async () => {
    const message = 'Soal terakhir sebuah assignment tidak dapat dihapus. Tambahkan soal lain dulu.'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: { code: 'last_question', message } }),
    }))

    await expect(deleteQuestion('8')).rejects.toThrow(message)
  })

  it('keeps the last question in mock mode as the server does', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')

    // assignment-1 has the one question with id 1; assignment-2 has two.
    await expect(deleteQuestion('1')).rejects.toThrow('Soal terakhir')
    await expect(deleteQuestion('3')).resolves.toBeUndefined()
    await expect(deleteQuestion('2')).rejects.toThrow('Soal terakhir')
  })
})

describe('question resource limits', () => {
  it('reads the limits of one question', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => resourceLimit })
    vi.stubGlobal('fetch', fetchMock)

    await expect(getQuestionResourceLimit('8')).resolves.toEqual(resourceLimit)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/questions/8/resource-limit')
  })

  it('rejects limits that are missing or not positive', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ...resourceLimit, memory_mb: 0 }),
    }))

    await expect(getQuestionResourceLimit('8')).rejects.toThrow('tidak sesuai format')
  })

  it('puts the limits of one question', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => resourceLimit })
    vi.stubGlobal('fetch', fetchMock)

    await expect(updateQuestionResourceLimit('8', resourceLimit)).resolves.toEqual(resourceLimit)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/questions/8/resource-limit')
    expect(fetchMock.mock.calls[0][1].method).toBe('PUT')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(resourceLimit)
  })
})
