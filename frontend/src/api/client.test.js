import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_SESSION_INVALIDATED, apiRequest, throwApiError, throwMockApiError } from './client.js'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('apiRequest token refresh', () => {
  it('rotates tokens then retries the original request once', async () => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'old-refresh-token')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
        }),
      })
      .mockResolvedValueOnce({ status: 200, ok: true })
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status: 200 })

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/auth/refresh')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      refresh_token: 'old-refresh-token',
    })
    expect(fetchMock.mock.calls[2][1].headers.get('Authorization')).toBe(
      'Bearer new-access-token',
    )
    expect(localStorage.getItem('token')).toBe('new-access-token')
    expect(localStorage.getItem('refresh_token')).toBe('new-refresh-token')
  })

  it('preserves the existing refresh token when refresh only returns a new access token', async () => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'existing-refresh-token')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: 'new-access-token' }),
      })
      .mockResolvedValueOnce({ status: 200, ok: true })
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status: 200 })

    expect(localStorage.getItem('token')).toBe('new-access-token')
    expect(localStorage.getItem('refresh_token')).toBe('existing-refresh-token')
  })

  it('clears stored credentials when refreshing fails', async () => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'invalid-refresh-token')
    localStorage.setItem('user', JSON.stringify({ id: 'user-1' }))
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({ status: 401, ok: false })
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status: 401 })

    expect(localStorage.getItem('token')).toBeNull()
    expect(localStorage.getItem('refresh_token')).toBeNull()
    expect(localStorage.getItem('user')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  // A restart of the backend answers 502 or 503 for a moment. That says nothing about the session.
  it.each([429, 500, 502, 503])('keeps the session when the refresh answers %d', async (status) => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'valid-refresh-token')
    localStorage.setItem('user', JSON.stringify({ id: 'user-1' }))
    const invalidated = vi.fn()
    window.addEventListener(AUTH_SESSION_INVALIDATED, invalidated)
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({ status, ok: false }))

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status })

    window.removeEventListener(AUTH_SESSION_INVALIDATED, invalidated)
    expect(invalidated).not.toHaveBeenCalled()
    expect(localStorage.getItem('refresh_token')).toBe('valid-refresh-token')
    expect(localStorage.getItem('user')).not.toBeNull()
  })

  it('uses the token another tab already renewed instead of rotating again', async () => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'old-refresh-token')
    const fetchMock = vi.fn()
      .mockImplementationOnce(async () => {
        localStorage.setItem('token', 'token-of-other-tab')
        localStorage.setItem('refresh_token', 'refresh-of-other-tab')
        return { status: 401, ok: false }
      })
      .mockResolvedValueOnce({ status: 200, ok: true })
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status: 200 })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][1].headers.get('Authorization')).toBe('Bearer token-of-other-tab')
  })

  it('keeps the session when another tab rotates the refresh token first', async () => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'old-refresh-token')
    localStorage.setItem('user', JSON.stringify({ id: 'user-1' }))
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockImplementationOnce(async () => {
        localStorage.setItem('token', 'token-of-other-tab')
        localStorage.setItem('refresh_token', 'refresh-of-other-tab')
        return { status: 401, ok: false }
      })
      .mockResolvedValueOnce({ status: 200, ok: true })
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status: 200 })

    expect(localStorage.getItem('refresh_token')).toBe('refresh-of-other-tab')
    expect(fetchMock.mock.calls[2][1].headers.get('Authorization')).toBe('Bearer token-of-other-tab')
  })

  it('renews under a lock that all tabs share, where the browser has one', async () => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'old-refresh-token')
    const request = vi.fn(async (_name, callback) => {
      // Another tab held the lock and renewed the session in the meantime.
      localStorage.setItem('token', 'token-of-other-tab')
      return callback()
    })
    vi.stubGlobal('navigator', { locks: { request } })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValueOnce({ status: 200, ok: true })
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status: 200 })

    expect(request).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not send the request again as the person who signed in from another tab', async () => {
    localStorage.setItem('token', 'expired-access-token')
    localStorage.setItem('refresh_token', 'old-refresh-token')
    localStorage.setItem('user', JSON.stringify({ id: 'user-1' }))
    const fetchMock = vi.fn().mockImplementationOnce(async () => {
      localStorage.setItem('token', 'token-of-someone-else')
      localStorage.setItem('user', JSON.stringify({ id: 'user-2' }))
      return { status: 401, ok: false }
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/assignments')).resolves.toMatchObject({ status: 401 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('API errors', () => {
  it('surfaces the SRS error envelope message', async () => {
    const response = {
      status: 400,
      json: async () => ({
        error: { code: 'VALIDATION_ERROR', message: 'Batas memori tidak valid.' },
      }),
    }

    await expect(throwApiError(response, 'Permintaan gagal.')).rejects.toThrow(
      'Batas memori tidak valid.',
    )
  })

  it('routes mock failures through the same SRS error envelope', async () => {
    await expect(
      throwMockApiError('email_already_exists', 'Email sudah terdaftar.', 409),
    ).rejects.toThrow('Email sudah terdaftar.')
  })

  it('explains rate limiting and honors Retry-After when supplied', async () => {
    const response = {
      status: 429,
      headers: new Headers({ 'Retry-After': '12' }),
      json: async () => ({}),
    }

    await expect(throwApiError(response, 'Permintaan gagal.')).rejects.toThrow(
      'Terlalu banyak permintaan. Coba lagi dalam 12 detik.',
    )
  })

  it('carries the status and the Retry-After seconds on the error, also with an API message', async () => {
    const response = {
      status: 429,
      headers: new Headers({ 'Retry-After': '30' }),
      json: async () => ({ error: { code: 'rate_limited', message: 'Tunggu 30 detik.' } }),
    }

    await expect(throwApiError(response, 'Permintaan gagal.')).rejects.toMatchObject({
      message: 'Tunggu 30 detik.',
      status: 429,
      retryAfter: 30,
    })
  })

  it.each([
    [429, 'soon', null],
    [503, '30', null],
  ])('gives no countdown for status %d with Retry-After %s', async (status, header, expected) => {
    const response = { status, headers: new Headers({ 'Retry-After': header }), json: async () => ({}) }

    await expect(throwApiError(response, 'Permintaan gagal.')).rejects.toMatchObject({
      status,
      retryAfter: expected,
    })
  })
})
