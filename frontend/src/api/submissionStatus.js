import { apiRequest, throwApiError } from './client.js'
import { markMockSubmissionGraded } from './submissionHistory.js'

const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED'])
const VALID_STATUSES = new Set(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'])
const POLL_INTERVAL_MS = 3000

function readStatusMessage(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !VALID_STATUSES.has(payload.status) ||
    !Number.isInteger(payload.current_test) ||
    payload.current_test < 0 ||
    !Number.isInteger(payload.total_tests) ||
    payload.total_tests < 0 ||
    payload.current_test > payload.total_tests
  ) {
    throw new Error('Pesan status submission tidak sesuai format yang diharapkan.')
  }

  return {
    status: payload.status,
    current_test: payload.current_test,
    total_tests: payload.total_tests,
  }
}

function readPollingStatus(payload, submissionId) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    (typeof payload.id !== 'string' && typeof payload.id !== 'number') ||
    String(payload.id) !== String(submissionId) ||
    !VALID_STATUSES.has(payload.status)
  ) {
    throw new Error('Respons status submission tidak sesuai format yang diharapkan.')
  }

  return {
    status: payload.status,
    current_test: null,
    total_tests: null,
  }
}

async function getSubmissionStatus(submissionId) {
  const response = await apiRequest(`/submissions/${encodeURIComponent(submissionId)}`)
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat status submission (${response.status}).`)
  }

  const payload = await response.json()
  return readPollingStatus(payload, submissionId)
}

async function getWebSocketTicket(submissionId) {
  const response = await apiRequest('/ws-tickets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ submission_id: submissionId }),
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal memperoleh tiket WebSocket (${response.status}).`)
  }

  const payload = await response.json()
  if (typeof payload?.ticket !== 'string' || !payload.ticket) {
    throw new Error('Respons tiket WebSocket tidak sesuai format yang diharapkan.')
  }
  return payload.ticket
}

function createWebSocketUrl(submissionId, ticket) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const url = new URL(`/ws/v1/submissions/${encodeURIComponent(submissionId)}`, window.location.href)
  url.protocol = protocol
  url.searchParams.set('ticket', ticket)
  return url.toString()
}

function startMockStatus(submissionId, onStatus) {
  const updates = [
    { status: 'QUEUED', current_test: 0, total_tests: 3 },
    { status: 'RUNNING', current_test: 1, total_tests: 3 },
    { status: 'RUNNING', current_test: 2, total_tests: 3 },
    { status: 'COMPLETED', current_test: 3, total_tests: 3 },
  ]
  let index = 0

  onStatus(updates[index])
  const timer = window.setInterval(() => {
    index += 1
    onStatus(updates[index])
    if (index === updates.length - 1) {
      // The mock grades the submission the way the stream says: the history then shows its score.
      markMockSubmissionGraded(submissionId)
      window.clearInterval(timer)
    }
  }, 600)

  return () => window.clearInterval(timer)
}

export function subscribeToSubmissionStatus(submissionId, handlers) {
  const { onStatus, onFallback, onError } = handlers

  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return startMockStatus(submissionId, onStatus)
  }

  let disposed = false
  let terminal = false
  let fallbackStarted = false
  let pollingTimer
  let socket

  function stop() {
    if (pollingTimer !== undefined) {
      window.clearInterval(pollingTimer)
      pollingTimer = undefined
    }
    if (socket && socket.readyState < WebSocket.CLOSING) {
      socket.close()
    }
  }

  function publishStatus(status) {
    onStatus(status)
    if (TERMINAL_STATUSES.has(status.status)) {
      terminal = true
      stop()
    }
  }

  function receiveStatus(payload) {
    publishStatus(readStatusMessage(payload))
  }

  async function poll() {
    try {
      const status = await getSubmissionStatus(submissionId)
      // Polls can overlap: one that was slow must not undo a terminal status, and none may report to a
      // page that has moved on to another submission.
      if (!disposed && !terminal) {
        publishStatus(status)
      }
    } catch (error) {
      if (!disposed && !terminal) {
        onError(error.message)
      }
    }
  }

  function startPolling() {
    if (disposed || terminal || fallbackStarted) {
      return
    }
    fallbackStarted = true
    onFallback('Koneksi real-time terputus. Status diperbarui melalui polling setiap 3 detik.')
    poll()
    pollingTimer = window.setInterval(poll, POLL_INTERVAL_MS)
  }

  getWebSocketTicket(submissionId)
    .then((ticket) => {
      if (disposed || terminal) {
        return
      }
      try {
        socket = new WebSocket(createWebSocketUrl(submissionId, ticket))
      } catch {
        startPolling()
        return
      }

      socket.onmessage = (event) => {
        if (disposed || terminal) {
          return
        }
        try {
          receiveStatus(JSON.parse(event.data))
        } catch (error) {
          onError(error.message)
          startPolling()
          socket.close()
        }
      }
      socket.onerror = () => {
        startPolling()
        if (!terminal && socket.readyState < WebSocket.CLOSING) {
          socket.close()
        }
      }
      socket.onclose = () => {
        if (!disposed && !terminal) {
          startPolling()
        }
      }
    })
    .catch((error) => {
      if (!disposed) {
        onError(error.message)
        startPolling()
      }
    })

  return () => {
    disposed = true
    stop()
  }
}
