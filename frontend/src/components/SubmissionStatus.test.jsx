import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { subscribeToSubmissionStatus } from '../api/submissionStatus.js'
import SubmissionStatus from './SubmissionStatus.jsx'

vi.mock('../api/submissionStatus.js', () => ({
  subscribeToSubmissionStatus: vi.fn(),
}))

const statuses = [
  ['QUEUED', 'Antre'],
  ['RUNNING', 'Sedang berjalan'],
  ['COMPLETED', 'Selesai'],
  ['FAILED', 'Pipeline gagal'],
  ['CANCELLED', 'Dibatalkan'],
]

let handlers

beforeEach(() => {
  handlers = null
  subscribeToSubmissionStatus.mockImplementation((_id, callbacks) => {
    handlers = callbacks
    callbacks.onStatus({ status: 'QUEUED', current_test: 0, total_tests: 3 })
    return vi.fn()
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('SubmissionStatus', () => {
  it.each(statuses)('shows the %s status badge', (status, label) => {
    render(<SubmissionStatus submissionId="submission-1" />)

    act(() => handlers.onStatus({ status, current_test: 1, total_tests: 3 }))

    expect(screen.getByTestId('submission-status-badge')).toHaveTextContent(label)
  })

  it('draws one cell per test up to 30 tests and a plain bar beyond', () => {
    const { container } = render(<SubmissionStatus submissionId="submission-1" />)
    act(() => handlers.onStatus({ status: 'RUNNING', current_test: 1, total_tests: 30 }))
    expect(container.querySelectorAll('[role="progressbar"] > span')).toHaveLength(30)

    act(() => handlers.onStatus({ status: 'RUNNING', current_test: 1, total_tests: 31 }))
    expect(container.querySelectorAll('[role="progressbar"] > span')).toHaveLength(0)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '31')
  })

  it('shows test progress', () => {
    render(<SubmissionStatus submissionId="submission-1" />)

    act(() => handlers.onStatus({ status: 'RUNNING', current_test: 2, total_tests: 4 }))

    expect(screen.getByText('Test 2 dari 4')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '4')
  })

  it('hides progress when the polling API only reports the submission status', () => {
    render(<SubmissionStatus submissionId="submission-1" />)

    act(() => handlers.onStatus({ status: 'RUNNING', current_test: null, total_tests: null }))

    expect(screen.getByTestId('submission-status-badge')).toHaveTextContent('Sedang berjalan')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.queryByText(/Test \d+ dari \d+/)).not.toBeInTheDocument()
  })

  it('explains when polling is used after the WebSocket disconnects', () => {
    render(<SubmissionStatus submissionId="submission-1" />)

    act(() =>
      handlers.onFallback(
        'Koneksi real-time terputus. Status diperbarui melalui polling setiap 3 detik.',
      ),
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'Koneksi real-time terputus. Status diperbarui melalui polling setiap 3 detik.',
    )
  })
})
