import { useState } from 'react'
import {
  constructOptions,
  maxForbiddenNames,
  parseNames,
  validateCodeRules,
} from '../../api/codeRules.js'
import {
  createLecturerAssignment,
  updateLecturerAssignment,
  updateResourceLimit,
} from '../../api/lecturerAssignments.js'
import {
  assignmentToForm,
  emptyAssignment,
  emptyLimits,
  limitsToForm,
  resourceLimitFields,
  validateResourceLimits,
} from './assignmentFields.js'
import { kindLabels } from '../../api/assignmentSchedule.js'
import { languageOptions, languages } from '../../api/languages.js'
import DescriptionField from './DescriptionField.jsx'

// The fields of an assignment and of its resource limits, as one form. Without `assignment` it
// creates one in `courseId` (an assignment is always created together with its limits, SRS 7.1);
// with `assignment` and `limits` it changes them. After a failed limit save the assignment fields
// are already stored, so a retry only repeats what failed.
function AssignmentForm({ assignment, courseId, limits, onSaved, setError, setSuccess }) {
  const isEditing = Boolean(assignment)
  const [form, setForm] = useState(() => (isEditing ? assignmentToForm(assignment) : emptyAssignment))
  const [limitForm, setLimitForm] = useState(() => (isEditing ? limitsToForm(limits) : emptyLimits))

  function handleChange(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  function handleKindChange(event) {
    const kind = event.target.value
    // A practice assignment or a pre-test is usually open all the time: start from that unless the
    // lecturer already typed deadlines.
    setForm((current) => ({
      ...current,
      kind,
      always_open: kind !== 'GRADED' && !current.deadline_at && !current.late_until_at,
    }))
  }

  function toggleConstruct(value, checked) {
    setForm((current) => ({
      ...current,
      forbidden_constructs: checked
        ? [...current.forbidden_constructs, value]
        : current.forbidden_constructs.filter((item) => item !== value),
    }))
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    const numericLimits = Object.fromEntries(
      Object.entries(limitForm).map(([name, value]) => [name, Number(value)]),
    )
    const limitError = validateResourceLimits(numericLimits)
    if (limitError) {
      setError(limitError)
      return
    }
    if (!form.title.trim() || !form.description.trim()) {
      setError('Judul dan deskripsi wajib diisi.')
      return
    }
    const alwaysOpen = form.kind !== 'GRADED' && form.always_open
    if (!alwaysOpen) {
      if (
        !Number.isFinite(Date.parse(form.deadline_at)) ||
        !Number.isFinite(Date.parse(form.late_until_at))
      ) {
        setError('Deadline dan batas akhir keterlambatan wajib diisi.')
        return
      }
      if (Date.parse(form.late_until_at) < Date.parse(form.deadline_at)) {
        setError('Batas akhir keterlambatan harus sama dengan atau setelah deadline.')
        return
      }
    }
    const maxAttempts = Number(form.max_attempts)
    if (form.kind === 'PRETEST' && (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 1000)) {
      setError('Jumlah percobaan pre-test harus bilangan bulat 1 sampai 1000.')
      return
    }
    // Code rules read Python syntax only, so another language always sends none.
    const codeRules = form.language === 'python'
      ? { constructs: form.forbidden_constructs, names: parseNames(form.forbidden_names) }
      : { constructs: [], names: [] }
    const codeRulesError = validateCodeRules(codeRules)
    if (codeRulesError) {
      setError(codeRulesError)
      return
    }
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      kind: form.kind,
      ...(form.kind === 'PRETEST' && { max_attempts: maxAttempts }),
      deadline_at: alwaysOpen ? null : new Date(form.deadline_at).toISOString(),
      late_until_at: alwaysOpen ? null : new Date(form.late_until_at).toISOString(),
      code_rules: codeRules,
      language: form.language,
    }

    try {
      const saved = isEditing
        ? await updateLecturerAssignment(assignment.id, payload)
        : await createLecturerAssignment(courseId, payload, numericLimits)
      if (isEditing) {
        await updateResourceLimit(saved.id, numericLimits)
      }
      onSaved(saved, numericLimits)
    } catch (saveError) {
      setError(saveError.message)
      // A refused language change (the assignment has submissions) must not stay in the select, or
      // it looks as if it were still pending.
      if (isEditing && saveError.status === 409) {
        setForm((current) => ({ ...current, language: assignment.language ?? 'python' }))
      }
    }
  }

  const section = 'space-y-4 border-t border-line pt-5 first-of-type:border-t-0 first-of-type:pt-0'
  const legend = 'mb-1 text-base font-semibold'

  return (
    <form className="space-y-5 rounded-lg border border-line bg-surface p-5" onSubmit={save}>
      <h2 className="text-lg font-semibold">{isEditing ? 'Ubah assignment' : 'Buat assignment'}</h2>
      <fieldset className={section}>
        <legend className={legend}>Soal</legend>
        <label className="block">
          <span className="mb-1 block font-medium">Judul</span>
          <input
            className="w-full rounded-md border border-line-strong p-2"
            name="title"
            onChange={handleChange}
            required
            value={form.title}
          />
        </label>
        <DescriptionField onChange={handleChange} value={form.description} />
        <div>
          <label className="mb-1 block font-medium" htmlFor="assignment-language">
            Bahasa pemrograman
          </label>
          <select
            aria-describedby="language-help"
            className="w-full max-w-xs rounded-md border border-line-strong bg-surface p-2"
            id="assignment-language"
            name="language"
            onChange={handleChange}
            value={form.language}
          >
            {languageOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-sm text-muted" id="language-help">
            Mahasiswa hanya dapat mengirim berkas {languages[form.language]?.extension ?? ''} untuk
            soal ini. Bahasa tidak dapat diubah setelah ada submission.
          </p>
        </div>
      </fieldset>
      <fieldset className={section}>
        <legend className={legend}>Jenis</legend>
        <div className="space-y-2" role="radiogroup" aria-label="Jenis assignment">
          {[
            { value: 'GRADED', help: 'Nilainya dihitung. Wajib punya deadline.' },
            {
              value: 'PRACTICE',
              help: 'Latihan: tidak dinilai, boleh dicoba sebanyak apa pun. Deadline boleh dikosongkan.',
            },
            {
              value: 'PRETEST',
              help: 'Tidak dinilai, jumlah percobaan per mahasiswa dibatasi. Deadline boleh dikosongkan.',
            },
          ].map(({ value, help }) => (
            <label className="flex items-start gap-2" key={value}>
              <input
                checked={form.kind === value}
                className="mt-1"
                name="kind"
                onChange={handleKindChange}
                type="radio"
                value={value}
              />
              <span>
                <span className="font-medium">{kindLabels[value]}</span>
                <span className="block text-sm text-muted">{help}</span>
              </span>
            </label>
          ))}
        </div>
        {form.kind === 'PRETEST' && (
          <label className="block max-w-xs">
            <span className="mb-1 block font-medium">Jumlah percobaan per mahasiswa</span>
            <input
              className="w-full rounded-md border border-line-strong p-2"
              inputMode="numeric"
              max="1000"
              min="1"
              name="max_attempts"
              onChange={handleChange}
              required
              type="number"
              value={form.max_attempts}
            />
            <span className="mt-1 block text-sm text-muted">
              Percobaan yang dibatalkan tidak dihitung.
            </span>
          </label>
        )}
      </fieldset>
      <fieldset className={section}>
        <legend className={legend}>Jadwal</legend>
        {form.kind !== 'GRADED' && (
          <label className="flex items-start gap-2">
            <input
              checked={form.always_open}
              className="mt-1"
              onChange={(event) =>
                setForm((current) => ({ ...current, always_open: event.target.checked }))
              }
              type="checkbox"
            />
            <span>Tanpa deadline (selalu dibuka)</span>
          </label>
        )}
        {(form.kind === 'GRADED' || !form.always_open) && (
          <>
            <p className="text-sm text-muted">
              Sampai deadline submission diterima biasa. Sesudahnya sampai batas akhir keterlambatan
              masih diterima dan ditandai terlambat, tanpa potongan nilai.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { name: 'deadline_at', label: 'Deadline' },
                { name: 'late_until_at', label: 'Batas akhir keterlambatan' },
              ].map(({ name, label }) => (
                <label className="block" key={name}>
                  <span className="mb-1 block font-medium">{label}</span>
                  <input
                    className="w-full rounded-md border border-line-strong p-2"
                    name={name}
                    onChange={handleChange}
                    required
                    type="datetime-local"
                    value={form[name]}
                  />
                </label>
              ))}
            </div>
          </>
        )}
      </fieldset>
      {form.language === 'python' && (
      <fieldset className={section}>
        <legend className={legend}>Aturan kode</legend>
        <p className="text-sm text-muted" id="code-rules-help">
          Opsional. Kode yang melanggar satu aturan tidak dijalankan: semua test case mendapat status
          RULE_VIOLATION dan nilai 0, dengan nomor baris pelanggaran pada test case yang terlihat.
          Aturan ini alat pengajaran, bukan batas keamanan: pemanggilan yang disembunyikan, misalnya
          lewat <code className="rounded bg-inset px-1 font-mono text-xs text-ink">getattr</code>,{' '}
          <code className="rounded bg-inset px-1 font-mono text-xs text-ink">eval</code> atau{' '}
          <code className="rounded bg-inset px-1 font-mono text-xs text-ink">map</code>, tetap
          lolos kecuali namanya ikut dilarang. Untuk soal tanpa perulangan, centang for, while, dan
          comprehension.
        </p>
        <div aria-describedby="code-rules-help" className="space-y-2" role="group" aria-label="Konstruksi yang dilarang">
          {constructOptions.map((option) => (
            <label className="flex items-start gap-2" key={option.value}>
              <input
                checked={form.forbidden_constructs.includes(option.value)}
                className="mt-1"
                onChange={(event) => toggleConstruct(option.value, event.target.checked)}
                type="checkbox"
              />
              <span>
                {option.label}{' '}
                <code className="rounded bg-inset px-1 font-mono text-xs text-muted">{option.example}</code>
              </span>
            </label>
          ))}
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="forbidden-names">
            Nama yang dilarang
          </label>
          <input
            aria-describedby="code-names-help"
            className="w-full rounded-md border border-line-strong p-2 font-mono"
            id="forbidden-names"
            name="forbidden_names"
            onChange={handleChange}
            placeholder="sorted, sum, map"
            value={form.forbidden_names}
          />
          <p className="mt-1 text-sm text-muted" id="code-names-help">
            Pisahkan dengan koma atau spasi, maksimal {maxForbiddenNames} nama. Dicocokkan dengan nama
            variabel dan fungsi, nama atribut, dan nama modul yang di-import.
          </p>
        </div>
      </fieldset>
      )}
      <fieldset className={section}>
        <legend className={legend}>Batas sumber daya</legend>
        <p className="text-sm text-muted" id="limits-help">
          Berlaku untuk setiap test case. Ukuran tmpfs ditambah 16 MB tidak boleh melebihi batas
          memori, dan dua kali output maksimum harus lebih kecil dari ukuran tmpfs.
        </p>
        {form.language !== 'python' && (
          <p className="text-sm text-attention" id="limits-language-help">
            Node.js sendiri memakai sekitar 128 MB memori dan beberapa proses. Untuk{' '}
            {languages[form.language]?.label}, isi batas memori minimal 128 MB dan jumlah proses
            minimal 16, atau program akan gagal sebelum sempat berjalan.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {resourceLimitFields.map(({ name, label }) => (
            <label className="block" key={name}>
              <span className="mb-1 block font-medium">{label}</span>
              <input
                aria-describedby="limits-help"
                className="w-full rounded-md border border-line-strong p-2"
                min="1"
                name={name}
                onChange={(event) =>
                  setLimitForm((current) => ({ ...current, [name]: event.target.value }))
                }
                required
                step="1"
                type="number"
                value={limitForm[name]}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="border-t border-line pt-5">
        <button className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover" type="submit">
          {isEditing ? 'Simpan perubahan' : 'Buat assignment'}
        </button>
      </div>
    </form>
  )
}

export default AssignmentForm
