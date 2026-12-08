import { useEffect, useState } from 'react'
import { subscribeToSubmissionStatus } from '../api/submissionStatus.js'
import { MAX_STRIP_CELLS, statusLabels, statusStyles } from './status.js'
import { LiveStrip } from './TestStrip.jsx'

// onStatusChange, when given, is called with every status the submission reaches, so the page around this
// component can keep its own text in step with the badge.
function SubmissionStatus({ submissionId, onStatusChange }) {
  const [status, setStatus] = useState({
    status: 'QUEUED',
    current_test: 0,
    total_tests: 0,
  })
  const [fallbackMessage, setFallbackMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    return subscribeToSubmissionStatus(submissionId, {
      onStatus: (nextStatus) => {
        setStatus(nextStatus)
        setErrorMessage('')
        onStatusChange?.(nextStatus.status)
      },
      onFallback: setFallbackMessage,
      onError: setErrorMessage,
    })
  }, [submissionId, onStatusChange])

  const progress = status.total_tests
    ? Math.round((status.current_test / status.total_tests) * 100)
    : 0

  return (
    <section aria-label={`Status submission ${submissionId}`} className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`rounded-full px-3 py-1 text-sm font-medium ${statusStyles[status.status]}`}
          data-testid="submission-status-badge"
        >
          {statusLabels[status.status]}
        </span>
        {status.total_tests > 0 && (
          <span className="text-sm text-ink">
            Test {status.current_test} dari {status.total_tests}
          </span>
        )}
      </div>
      {status.total_tests !== null && status.total_tests > 0 && status.total_tests <= MAX_STRIP_CELLS && (
        <LiveStrip
          current={status.current_test}
          running={status.status === 'RUNNING'}
          total={status.total_tests}
        />
      )}
      {status.total_tests !== null && (status.total_tests === 0 || status.total_tests > MAX_STRIP_CELLS) && (
        <div
          aria-label="Progress pengujian"
          aria-valuemax={status.total_tests || 1}
          aria-valuemin={0}
          aria-valuenow={status.current_test}
          className="h-2 overflow-hidden rounded-full bg-raised"
          role="progressbar"
        >
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
      {fallbackMessage && (
        <p className="text-sm text-attention" role="status">
          {fallbackMessage}
        </p>
      )}
      {errorMessage && (
        <p className="text-sm text-danger" role="alert">
          Gagal memperbarui status: {errorMessage}
        </p>
      )}
    </section>
  )
}

export default SubmissionStatus
