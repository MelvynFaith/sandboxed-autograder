import { formatNames, parseNames, validateCodeRules } from '../../api/codeRules.js'
import { isPythonOnly } from '../../api/languages.js'

export const resourceLimitFields = [
  { name: 'cpu_time_ms', label: 'Batas waktu CPU (ms)' },
  { name: 'memory_mb', label: 'Batas memori (MB)' },
  { name: 'max_processes', label: 'Jumlah proses maksimum' },
  { name: 'timeout_s', label: 'Waktu maksimum (detik)' },
  { name: 'max_output_bytes', label: 'Output maksimum (byte)' },
  { name: 'tmpfs_size_mb', label: 'Ukuran tmpfs (MB)' },
]

export const emptyLimits = Object.fromEntries(resourceLimitFields.map(({ name }) => [name, '']))
export const emptyAssignment = {
  title: '',
  description: '',
  kind: 'GRADED',
  max_attempts: '',
  always_open: false,
  deadline_at: '',
  late_until_at: '',
}

// The languages and code rules of a question. A new assignment's first question starts from these.
export const emptyQuestionForm = {
  languages: ['python'],
  forbidden_constructs: [],
  forbidden_names: '',
}

// The code rules of a question form, or the message why they cannot be saved. Rules read Python syntax
// only, so they need Python to be the one and only language; a question must allow at least one language.
export function questionCodeRules(form) {
  if (form.languages.length === 0) {
    return { error: 'Pilih minimal satu bahasa untuk soal ini.' }
  }
  const rules = { constructs: form.forbidden_constructs, names: parseNames(form.forbidden_names) }
  const error = validateCodeRules(rules)
  if (error) {
    return { error }
  }
  if (!isPythonOnly(form.languages) && (rules.constructs.length > 0 || rules.names.length > 0)) {
    return {
      error: 'Aturan kode hanya bisa dipakai jika Python satu-satunya bahasa soal ini. Kosongkan aturan kode atau pilih hanya Python.',
    }
  }
  return { rules }
}

// The value of a datetime-local input is a wall-clock time without a zone. Deadlines are entered and
// shown in WIB (UTC+7, SRS Bagian 7) whatever time zone the browser uses.
const WIB_OFFSET_MS = 7 * 3_600_000

export function toWibDateTime(value) {
  if (!value) {
    return ''
  }
  return new Date(new Date(value).getTime() + WIB_OFFSET_MS).toISOString().slice(0, 16)
}

// Milliseconds since the epoch for a datetime-local value read as WIB; NaN when it is empty or invalid.
export function parseWibDateTime(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value ?? '')) {
    return Number.NaN
  }
  return Date.parse(`${value}:00+07:00`)
}

export function assignmentToForm(assignment) {
  return {
    title: assignment.title,
    description: assignment.description,
    kind: assignment.kind ?? 'GRADED',
    max_attempts: assignment.maxAttempts === null || assignment.maxAttempts === undefined
      ? ''
      : String(assignment.maxAttempts),
    always_open: !assignment.deadlineAt,
    deadline_at: toWibDateTime(assignment.deadlineAt),
    late_until_at: toWibDateTime(assignment.lateUntilAt),
  }
}

export function questionToForm(question) {
  return {
    languages: question.languages,
    forbidden_constructs: question.codeRules.constructs,
    forbidden_names: formatNames(question.codeRules.names),
  }
}

export function limitsToForm(limits) {
  return Object.fromEntries(resourceLimitFields.map(({ name }) => [name, String(limits[name])]))
}

export function validateResourceLimits(limits) {
  if (Object.values(limits).some(
    (value) => !Number.isInteger(value) || value <= 0 || value > 2_147_483_647,
  )) {
    return 'Semua batas sumber daya harus berupa bilangan bulat positif.'
  }
  if (limits.tmpfs_size_mb + 16 > limits.memory_mb) {
    return 'Ukuran tmpfs ditambah 16 MB tidak boleh melebihi batas memori.'
  }
  if (2 * limits.max_output_bytes >= limits.tmpfs_size_mb * 1024 ** 2) {
    return 'Dua kali batas output harus lebih kecil dari ukuran tmpfs dalam byte.'
  }
  return null
}
