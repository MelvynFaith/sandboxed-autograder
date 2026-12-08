// Display labels and styles shared by the history, report, recap and code views.

export {
  statusLabels as submissionStatusLabels,
  statusStyles as submissionStatusStyles,
  verdictLabel,
  verdictLabels,
  verdictStyles,
} from './status.js'

// Timestamps are stored in UTC and shown in WIB (UTC+7).
export const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
})

// Shows "total / max" once a submission is graded. Both scores are omitted by the API until then
// (and while it is QUEUED, RUNNING or CANCELLED), which is not an error.
export function formatScore(totalScore, maxScore) {
  if (totalScore == null) {
    return 'Belum dinilai'
  }
  return maxScore == null ? String(totalScore) : `${totalScore} / ${maxScore}`
}
