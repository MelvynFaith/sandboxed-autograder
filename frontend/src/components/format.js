// How a time and a score are written on screen, in one place. Timestamps are stored in UTC and shown
// in WIB (UTC+7) everywhere.

const wib = { timeZone: 'Asia/Jakarta' }

// "12 Okt 2026, 23.59": lists, tables and history.
export const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  ...wib,
})

// "12 Oktober 2026 pukul 23.59": the heads of a report or a code page, where there is room.
export const longDateFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'long',
  timeStyle: 'short',
  ...wib,
})

// Shows "total / max" once a submission is graded. The API omits both scores until then (and while
// the submission is QUEUED, RUNNING or CANCELLED), which is not an error.
export function formatScore(totalScore, maxScore) {
  if (totalScore == null) {
    return 'Belum dinilai'
  }
  return maxScore == null ? String(totalScore) : `${totalScore} / ${maxScore}`
}
