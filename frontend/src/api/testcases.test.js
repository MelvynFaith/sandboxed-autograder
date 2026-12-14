import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTestCase,
  deleteTestCase,
  getTestCases,
  updateTestCase,
} from './testcases.js'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 'test-token')
  vi.stubEnv('VITE_USE_MOCK', 'false')
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('test-case CRUD API', () => {
  const testCase = {
    external_id: 'tc_01',
    input: '2 3',
    expected_output: '5',
    weight: 10,
    is_hidden: true,
    match_mode: 'WHITESPACE_INSENSITIVE',
  }

  it('reads all pages of test cases and preserves the entity fields', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [{ id: 1, question_id: 42, ...testCase }],
          page: 1,
          page_size: 50,
          has_next: true,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [{
            id: 2,
            question_id: 42,
            ...testCase,
            external_id: 'tc_02',
            is_hidden: false,
          }],
          page: 2,
          page_size: 50,
          has_next: false,
        }),
      })
    vi.stubGlobal('fetch', fetchMock)

    await expect(getTestCases('42')).resolves.toEqual([
      {
        id: '1',
        questionId: '42',
        externalId: 'tc_01',
        input: '2 3',
        expectedOutput: '5',
        weight: 10,
        hidden: true,
        matchMode: 'WHITESPACE_INSENSITIVE',
      },
      {
        id: '2',
        questionId: '42',
        externalId: 'tc_02',
        input: '2 3',
        expectedOutput: '5',
        weight: 10,
        hidden: false,
        matchMode: 'WHITESPACE_INSENSITIVE',
      },
    ])
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/questions/42/testcases?page=1&page_size=50',
      '/api/v1/questions/42/testcases?page=2&page_size=50',
    ])
  })

  it('creates, updates, and deletes test cases with the backend request shapes', async () => {
    const saved = { id: 7, question_id: 42, ...testCase }
    const updated = { ...saved, weight: 12, is_hidden: false }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => saved })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => updated })
      .mockResolvedValueOnce({ ok: true, status: 204 })
    vi.stubGlobal('fetch', fetchMock)

    await expect(createTestCase('42', testCase)).resolves.toMatchObject({
      id: '7',
      questionId: '42',
      externalId: 'tc_01',
    })
    await expect(updateTestCase('7', { ...testCase, weight: 12, is_hidden: false }))
      .resolves.toMatchObject({ id: '7', weight: 12, hidden: false })
    await expect(deleteTestCase('7')).resolves.toBeUndefined()

    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method, options.body]))
      .toEqual([
        ['/api/v1/questions/42/testcases', 'POST', JSON.stringify(testCase)],
        [
          '/api/v1/testcases/7',
          'PUT',
          JSON.stringify({ ...testCase, weight: 12, is_hidden: false }),
        ],
        ['/api/v1/testcases/7', 'DELETE', undefined],
      ])
  })

  it('surfaces duplicate external IDs as a conflict', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        error: {
          code: 'test_case_external_id_exists',
          message: 'ID eksternal test case sudah digunakan pada assignment ini.',
        },
      }),
    }))

    await expect(createTestCase('42', testCase)).rejects.toThrow(
      'ID eksternal test case sudah digunakan pada assignment ini.',
    )
  })

  it('generates external IDs and persists mock test-case CRUD', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')

    const created = await createTestCase('42', { ...testCase, external_id: '' })
    expect(created.externalId).toBe('tc_01')
    await expect(getTestCases('42')).resolves.toEqual([created])

    const updated = await updateTestCase(created.id, {
      ...testCase,
      weight: 12,
      external_id: '',
    })
    expect(updated).toMatchObject({ externalId: 'tc_01', weight: 12 })
    await deleteTestCase(created.id)
    await expect(getTestCases('42')).resolves.toEqual([])
  })
})
