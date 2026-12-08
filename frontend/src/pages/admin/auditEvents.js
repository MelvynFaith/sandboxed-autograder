// The audit events (scheduler/internal/audit and the callers that write rows of their own) in words
// an administrator reads. The name the API uses stays visible beside the label and is what the filter
// sends. A name this list does not know is shown as it is.
export const auditEventLabels = {
  SANDBOX_VIOLATION: 'Pelanggaran sandbox',
  ROLE_CHANGED: 'Peran diubah',
  PASSWORD_RESET: 'Kata sandi direset',
  USER_DISABLED: 'Akun dinonaktifkan',
  USER_ENABLED: 'Akun diaktifkan',
  SETTINGS_CHANGED: 'Batas laju diubah',
  COURSE_CREATED: 'Course dibuat',
  ENROLLMENT_ADDED: 'Mahasiswa didaftarkan',
  ENROLLMENT_REMOVED: 'Mahasiswa dikeluarkan',
  ENROLLMENTS_IMPORTED: 'Enrollment diimpor',
  ASSIGNMENT_CREATED: 'Assignment dibuat',
  ASSIGNMENT_UPDATED: 'Assignment diubah',
  ASSIGNMENT_DELETED: 'Assignment dihapus',
  ASSIGNMENT_REGRADED: 'Assignment dinilai ulang',
  QUESTION_CREATED: 'Soal dibuat',
  QUESTION_UPDATED: 'Soal diubah',
  QUESTION_DELETED: 'Soal dihapus',
  RESOURCE_LIMIT_CHANGED: 'Batas sumber daya diubah',
  TESTCASE_CREATED: 'Test case dibuat',
  TESTCASE_UPDATED: 'Test case diubah',
  TESTCASE_DELETED: 'Test case dihapus',
  TESTCASES_IMPORTED: 'Test case diimpor',
  SUBMISSION_REGRADED: 'Submission dinilai ulang',
}

export function auditEventLabel(eventType) {
  return auditEventLabels[eventType] ?? eventType
}

// A date typed in the filter (a day in WIB) as the RFC 3339 instants the API takes. The end day is
// inclusive for the reader, so it becomes the start of the next day, which the API treats as exclusive.
const DAY_MS = 24 * 60 * 60 * 1000

export function wibDayStart(day) {
  return day ? `${day}T00:00:00+07:00` : ''
}

export function wibDayEnd(day) {
  if (!day) return ''
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS)
  return wibDayStart(next.toISOString().slice(0, 10))
}
