const API_BASE_URL = '/api/v1'
export const AUTH_SESSION_INVALIDATED = 'auth:session-invalidated'
let refreshRequest

function invalidateStoredSession() {
  localStorage.removeItem('token')
  localStorage.removeItem('refresh_token')
  localStorage.removeItem('user')
  window.dispatchEvent(new Event(AUTH_SESSION_INVALIDATED))
}

// Retry-After of a 429 in whole seconds, or null. The API sends it with every rate-limit refusal
// (FR-14), so the dashboard can count down instead of only quoting the number.
function retryAfterSeconds(response) {
  if (response.status !== 429) {
    return null
  }
  const value = response.headers?.get('Retry-After')
  return value && /^\d+$/.test(value) ? Number(value) : null
}

function apiFailure(message, response) {
  const error = new Error(message)
  error.status = response.status
  error.retryAfter = retryAfterSeconds(response)
  return error
}

export async function throwApiError(response, fallbackMessage, statusMessages = {}) {
  let payload
  try {
    payload = await response.json()
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof TypeError)) {
      throw error
    }
  }

  const apiError = payload?.error
  if (
    typeof apiError?.code === 'string' &&
    apiError.code &&
    typeof apiError.message === 'string' &&
    apiError.message.trim()
  ) {
    throw apiFailure(apiError.message, response)
  }

  const statusMessage = statusMessages[response.status]
  if (statusMessage) {
    throw apiFailure(
      typeof statusMessage === 'function' ? statusMessage(response) : statusMessage,
      response,
    )
  }

  if (response.status === 429) {
    const retryAfter = response.headers?.get('Retry-After')
    if (retryAfter && /^\d+$/.test(retryAfter)) {
      throw apiFailure(`Terlalu banyak permintaan. Coba lagi dalam ${retryAfter} detik.`, response)
    }
    throw apiFailure('Terlalu banyak permintaan. Silakan coba lagi nanti.', response)
  }

  throw apiFailure(fallbackMessage, response)
}

export async function throwMockApiError(code, message, status = 400) {
  await throwApiError({
    ok: false,
    status,
    json: async () => ({ error: { code, message } }),
  }, message)
}

function requestHeaders(options, token) {
  const headers = new Headers(options.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  return headers
}

// The answers of /auth/refresh that say the session itself is over. Anything else (a 5xx while the
// backend restarts, a 429) says nothing about the refresh token, so the session is kept.
const SESSION_OVER = new Set([400, 401, 403])

function storedUserId() {
  try {
    return JSON.parse(localStorage.getItem('user') ?? 'null')?.id
  } catch {
    return undefined
  }
}

// Renews the session of the request that was sent with `usedToken` and got a 401. Returns the access
// token to try again with, or the response to give the caller when there is none.
//
// A refresh token works once and all tabs share it through localStorage. So a token that has changed
// since the request was sent means that another request or another tab has already renewed the
// session: that token is used, and nothing is rotated or cleared.
async function renewSession(usedToken) {
  const current = localStorage.getItem('token')
  if (current && current !== usedToken) {
    return { token: current }
  }
  const refreshToken = localStorage.getItem('refresh_token')
  if (!refreshToken) {
    return {}
  }

  const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  })
  if (!response.ok) {
    if (!SESSION_OVER.has(response.status)) {
      return { response }
    }
    if (localStorage.getItem('refresh_token') !== refreshToken) {
      return { token: localStorage.getItem('token') }
    }
    invalidateStoredSession()
    return {}
  }

  const payload = await response.json()
  if (
    typeof payload?.access_token !== 'string' ||
    !payload.access_token ||
    (payload.refresh_token !== undefined &&
      (typeof payload.refresh_token !== 'string' || !payload.refresh_token))
  ) {
    invalidateStoredSession()
    throw new Error('Respons refresh token tidak sesuai format yang diharapkan.')
  }

  // The person signed out, or someone else signed in, while the answer was on its way. Storing the
  // new tokens now would bring the old session back.
  if (localStorage.getItem('refresh_token') !== refreshToken) {
    return { token: localStorage.getItem('token') }
  }
  localStorage.setItem('token', payload.access_token)
  if (payload.refresh_token !== undefined) {
    localStorage.setItem('refresh_token', payload.refresh_token)
  }
  return { token: payload.access_token }
}

// Tabs take turns through the Web Locks API. Browsers offer it on HTTPS and localhost only; without
// it renewSession still recovers when another tab was first.
function renewSessionInTurn(usedToken) {
  const locks = globalThis.navigator?.locks
  return locks
    ? locks.request('session-refresh', () => renewSession(usedToken))
    : renewSession(usedToken)
}

export async function apiRequest(path, options = {}, canRefresh = true) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const token = localStorage.getItem('token')
  const userId = storedUserId()
  const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    ...options,
    headers: requestHeaders(options, token),
  })
  if (response.status !== 401 || !canRefresh || normalizedPath === '/auth/refresh') {
    return response
  }

  refreshRequest ??= renewSessionInTurn(token).finally(() => {
    refreshRequest = undefined
  })
  const renewed = await refreshRequest
  // Never repeat the request as a different person who signed in from another tab.
  if (!renewed.token || storedUserId() !== userId) {
    return renewed.response ?? response
  }

  return fetch(`${API_BASE_URL}${normalizedPath}`, {
    ...options,
    headers: requestHeaders(options, renewed.token),
  })
}
