// Labels and formatters for the grading views (recap, report and code pages).

export { statusLabels, statusStyles, verdictLabel, verdictLabels, verdictStyles } from './status.js'

// Timestamps are stored in UTC and shown in WIB (UTC+7).
export const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
})

// The API omits both scores until a submission is graded, which is not an error.
export function formatScore(totalScore, maxScore) {
  if (totalScore == null) {
    return 'Belum dinilai'
  }
  return maxScore == null ? String(totalScore) : `${totalScore} / ${maxScore}`
}
