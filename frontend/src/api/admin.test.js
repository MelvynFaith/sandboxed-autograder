import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getAdminAuditLogs,
  getAdminUsers,
  getQueueStatus,
  getRateLimits,
  resetUserPassword,
  setUserDisabled,
  updateRateLimits,
  updateUserRole,
} from './admin.js'

function stubFetch(payload, ok = true, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, status, json: async () => payload })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const rateLimits = {
  max_active_submissions: 1,
  min_submission_interval_s: 30,
  max_submissions_per_assignment: 30,
}

beforeEach(() => {
  localStorage.setItem('token', 'admin-token')
  vi.stubEnv('VITE_USE_MOCK', 'false')
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('admin list pagination', () => {
  it.each([
    ['users', getAdminUsers, '/api/v1/admin/users?page=2&page_size=10'],
    ['audit logs', getAdminAuditLogs, '/api/v1/admin/audit-logs?page=2&page_size=10'],
  ])('requests a selected page of %s', async (_name, getList, expectedUrl) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], page: 2, page_size: 10, has_next: false }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(getList(2, 10)).resolves.toMatchObject({
      items: [],
      page: 2,
      pageSize: 10,
      hasNextPage: false,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      expectedUrl,
      expect.objectContaining({ headers: expect.any(Headers) }),
    )
  })
})

describe('admin queue status', () => {
  it('reads the queue and worker counts', async () => {
    const fetchMock = stubFetch({
      queue_depth: 4,
      workers: { alive: 1, configured: 2 },
      submissions: { queued: 4, running: 1 },
    })

    await expect(getQueueStatus()).resolves.toEqual({
      queueDepth: 4,
      workersAlive: 1,
      workersConfigured: 2,
      queued: 4,
      running: 1,
    })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/admin/queue')
  })

  it('rejects a response without the worker counts', async () => {
    stubFetch({ queue_depth: 0, submissions: { queued: 0, running: 0 } })

    await expect(getQueueStatus()).rejects.toThrow(
      'Respons status antrian tidak sesuai format yang diharapkan.',
    )
  })

  it('shows the API error message', async () => {
    stubFetch({ error: { code: 'not_found', message: 'Endpoint tidak ditemukan.' } }, false, 404)

    await expect(getQueueStatus()).rejects.toThrow('Endpoint tidak ditemukan.')
  })
})

describe('admin rate limits', () => {
  it('reads the three thresholds and drops other fields', async () => {
    const fetchMock = stubFetch({ ...rateLimits, updated_at: '2026-10-19T00:00:00Z' })

    await expect(getRateLimits()).resolves.toEqual(rateLimits)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/admin/rate-limits')
  })

  it.each([
    ['a negative value', { ...rateLimits, max_active_submissions: -1 }],
    ['an interval above one day', { ...rateLimits, min_submission_interval_s: 86401 }],
    ['a missing field', { max_active_submissions: 1, min_submission_interval_s: 30 }],
  ])('rejects a response with %s', async (_name, payload) => {
    stubFetch(payload)

    await expect(getRateLimits()).rejects.toThrow(
      'Respons batas laju tidak sesuai format yang diharapkan.',
    )
  })

  it('saves with PUT and a body of exactly the three thresholds', async () => {
    const saved = { ...rateLimits, max_active_submissions: 0, min_submission_interval_s: 60 }
    const fetchMock = stubFetch(saved)

    await expect(updateRateLimits({ ...saved, updated_at: 'ignored' })).resolves.toEqual(saved)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/admin/rate-limits')
    expect(options.method).toBe('PUT')
    expect(JSON.parse(options.body)).toEqual(saved)
  })

  it('validates the saved values in mock mode like the API', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')

    await expect(
      updateRateLimits({ ...rateLimits, max_submissions_per_assignment: 10001 }),
    ).rejects.toThrow('Nilai batas laju di luar rentang yang diizinkan.')
    await expect(getRateLimits()).resolves.toEqual(rateLimits)
  })
})

describe('resetUserPassword', () => {
  it('posts to the reset route and maps the user and the one-time password', async () => {
    const fetchMock = stubFetch({
      user: { id: 7, name: 'Ani', email: 'ani@example.test', role: 'STUDENT', must_change_password: true },
      password: 'K7QM-2XWD-9HPT',
    })

    await expect(resetUserPassword('7')).resolves.toEqual({
      user: { id: '7', name: 'Ani', email: 'ani@example.test', role: 'STUDENT', mustChangePassword: true, disabled: false },
      password: 'K7QM-2XWD-9HPT',
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/admin/users/7/password-reset')
    expect(init.method).toBe('POST')
    expect(init.body).toBeUndefined()
  })

  it('shows the server message, and refuses an answer without a password', async () => {
    stubFetch({ error: { code: 'invalid_request', message: 'Ganti kata sandi Anda sendiri lewat halaman profil.' } }, false, 400)
    await expect(resetUserPassword('1')).rejects.toThrow('lewat halaman profil')

    stubFetch({ user: { id: 7, name: 'Ani', email: 'a@x.test', role: 'STUDENT' } })
    await expect(resetUserPassword('7')).rejects.toThrow('tidak sesuai format')
  })
})

describe('the user list', () => {
  it('marks an account that still has a one-time password', async () => {
    stubFetch({
      items: [
        { id: 1, name: 'A', email: 'a@x.test', role: 'STUDENT', must_change_password: true },
        { id: 2, name: 'B', email: 'b@x.test', role: 'STUDENT' },
      ],
    })
    const page = await getAdminUsers()
    expect(page.items.map((user) => user.mustChangePassword)).toEqual([true, false])
  })
})

describe('setUserDisabled', () => {
  it('puts the flag to the disabled route and maps the user', async () => {
    const fetchMock = stubFetch({
      id: 7, name: 'Ani', email: 'ani@example.test', role: 'STUDENT', must_change_password: false, disabled: true,
    })

    await expect(setUserDisabled('7', true)).resolves.toEqual({
      id: '7', name: 'Ani', email: 'ani@example.test', role: 'STUDENT', mustChangePassword: false, disabled: true,
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/admin/users/7/disabled')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ disabled: true })
  })

  it('shows the server message, for example when it is the last administrator', async () => {
    stubFetch({ error: { code: 'last_admin', message: 'Administrator aktif terakhir tidak dapat dinonaktifkan.' } }, false, 409)
    await expect(setUserDisabled('1', true)).rejects.toThrow('Administrator aktif terakhir')
  })

  it('shows the server message when demoting the last administrator', async () => {
    const fetchMock = stubFetch(
      { error: { code: 'last_admin', message: 'Administrator aktif terakhir tidak dapat diturunkan perannya.' } },
      false,
      409,
    )
    await expect(updateUserRole('1', 'LECTURER')).rejects.toThrow('Administrator aktif terakhir')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/admin/users/1/role')
    expect(JSON.parse(init.body)).toEqual({ role: 'LECTURER' })
  })

  it('reads the flag in the user list, and treats a missing one as enabled', async () => {
    stubFetch({
      items: [
        { id: 1, name: 'A', email: 'a@x.test', role: 'STUDENT', disabled: true },
        { id: 2, name: 'B', email: 'b@x.test', role: 'STUDENT' },
      ],
    })
    const page = await getAdminUsers()
    expect(page.items.map((user) => user.disabled)).toEqual([true, false])
  })
})
