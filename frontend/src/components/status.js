// The one place that says what a submission status and a test verdict are called and what colour they
// get. The grading views (history, recap, report, code, live status) all read these maps, so a status
// is worded and coloured the same wherever it appears. The enum itself (PASSED, TIMEOUT, ...) is for
// the API and for tooltips; a person reads the label.

export const statusLabels = {
  QUEUED: 'Antre',
  RUNNING: 'Sedang berjalan',
  COMPLETED: 'Selesai',
  FAILED: 'Pipeline gagal',
  CANCELLED: 'Dibatalkan',
}

export const statusStyles = {
  QUEUED: 'bg-attention-tint text-attention',
  RUNNING: 'bg-accent-tint text-link',
  COMPLETED: 'bg-success-tint text-success',
  FAILED: 'bg-danger-tint text-danger',
  CANCELLED: 'bg-raised text-ink',
}

export const verdictLabels = {
  PASSED: 'Lulus',
  FAILED: 'Gagal',
  TIMEOUT: 'Waktu habis',
  MEMORY_LIMIT_EXCEEDED: 'Memori melebihi batas',
  RUNTIME_ERROR: 'Error saat berjalan',
  SYNTAX_ERROR: 'Error sintaks',
  SECURITY_VIOLATION: 'Pelanggaran keamanan',
  RULE_VIOLATION: 'Melanggar aturan kode',
  COMPILE_ERROR: 'Gagal kompilasi',
}

export const verdictStyles = {
  PASSED: 'bg-success-tint text-success',
  FAILED: 'bg-danger-tint text-danger',
  TIMEOUT: 'bg-attention-tint text-attention',
  MEMORY_LIMIT_EXCEEDED: 'bg-done-tint text-done',
  RUNTIME_ERROR: 'bg-danger-tint text-danger',
  SYNTAX_ERROR: 'bg-danger-tint text-danger',
  SECURITY_VIOLATION: 'bg-ink text-canvas',
  RULE_VIOLATION: 'bg-attention-tint text-attention',
  COMPILE_ERROR: 'bg-danger-tint text-danger',
}

// What a verdict looks like in the test strip besides its colour: a mark of its own, so the strip does
// not rely on colour alone (NFR-06, NFR-11).
export const verdictMarks = {
  PASSED: 'pass',
  FAILED: 'fail',
  TIMEOUT: 'time',
  MEMORY_LIMIT_EXCEEDED: 'warn',
  RUNTIME_ERROR: 'warn',
  SYNTAX_ERROR: 'warn',
  COMPILE_ERROR: 'warn',
  RULE_VIOLATION: 'warn',
  SECURITY_VIOLATION: 'blocked',
}

// Past this many tests the strip would fill several rows; the live status then uses a plain bar.
export const MAX_STRIP_CELLS = 30

// How many tests passed, as a sentence for the line next to the strip.
export function passedText(results) {
  const passed = results.filter((result) => result.verdict === 'PASSED').length
  return `${passed} dari ${results.length} test lulus`
}

export function verdictLabel(verdict) {
  return verdictLabels[verdict] ?? verdict
}
