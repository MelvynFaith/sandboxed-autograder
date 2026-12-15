// Texts of the per-test-case report (FR-10).

export const verdictExplanations = {
  FAILED: 'Keluaran program tidak sesuai dengan yang diharapkan.',
  TIMEOUT: 'Program melewati batas waktu eksekusi.',
  MEMORY_LIMIT_EXCEEDED: 'Program melebihi batas penggunaan memori.',
  RUNTIME_ERROR: 'Program mengalami kesalahan saat dijalankan.',
  SYNTAX_ERROR: 'Program memiliki kesalahan sintaks.',
  SECURITY_VIOLATION: 'Program melakukan operasi yang tidak diizinkan oleh sandbox.',
  RULE_VIOLATION: 'Kode melanggar aturan kode assignment ini, sehingga test case tidak dijalankan.',
  COMPILE_ERROR: 'Kode tidak lolos pemeriksaan tipe atau kompilasi, sehingga test case tidak dijalankan.',
}

// Verdicts given before any program ran: the code was refused (code rules) or did not compile. The
// report has no output, time or memory to show for them, and the numbers it carries are zeros.
export function neverRan(verdict) {
  return verdict === 'RULE_VIOLATION' || verdict === 'COMPILE_ERROR'
}

// Submissions may use the Python standard library only (SRS 2.6), so an import of anything else
// fails in the sandbox; the bare Python message does not say why.
const importError = /^(ModuleNotFoundError|ImportError)\b/
// Node.js reports a missing module as "Error: Cannot find module 'x'"; there is no npm in the sandbox.
const nodeImportError = /^Error: Cannot find module\b/

export function errorHint(message) {
  if (message && importError.test(message)) {
    return 'Hanya standard library Python yang tersedia; modul dari luar (misalnya yang dipasang dengan pip) tidak dapat di-import.'
  }
  if (message && nodeImportError.test(message)) {
    return 'Hanya modul bawaan Node.js yang tersedia; paket dari npm tidak dapat di-require atau di-import.'
  }
  return null
}
