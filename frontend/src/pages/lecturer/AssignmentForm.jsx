import { useState } from 'react'
import { parseNames, validateCodeRules } from '../../api/codeRules.js'
import { kindLabels } from '../../api/assignmentSchedule.js'
import {
  createLecturerAssignment,
  updateLecturerAssignment,
} from '../../api/lecturerAssignments.js'
import {
  assignmentToForm,
  emptyAssignment,
  emptyLimits,
  emptyQuestionForm,
  validateResourceLimits,
} from './assignmentFields.js'
import DescriptionField from './DescriptionField.jsx'
import QuestionFields from './QuestionFields.jsx'

// The settings of an assignment. Without `assignment` it creates one in `courseId`, together with
// its first question (the API needs the question's language, code rules and resource limits for
// that, SRS 7.1). With `assignment` it changes the assignment's own settings only: questions are
// edited on the Soal page.
function AssignmentForm({ assignment, courseId, onSaved, setError, setSuccess }) {
  const isEditing = Boolean(assignment)
  const [form, setForm] = useState(() => (
    isEditing ? assignmentToForm(assignment) : { ...emptyAssignment, ...emptyQuestionForm }
  ))
  const [limitForm, setLimitForm] = useState(emptyLimits)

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

  async function save(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    const numericLimits = Object.fromEntries(
      Object.entries(limitForm).map(([name, value]) => [name, Number(value)]),
    )
    if (!isEditing) {
      const limitError = validateResourceLimits(numericLimits)
      if (limitError) {
        setError(limitError)
        return
      }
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
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      kind: form.kind,
      ...(form.kind === 'PRETEST' && { max_attempts: maxAttempts }),
      deadline_at: alwaysOpen ? null : new Date(form.deadline_at).toISOString(),
      late_until_at: alwaysOpen ? null : new Date(form.late_until_at).toISOString(),
    }

    if (!isEditing) {
      // Code rules read Python syntax only, so another language always sends none.
      const codeRules = form.language === 'python'
        ? { constructs: form.forbidden_constructs, names: parseNames(form.forbidden_names) }
        : { constructs: [], names: [] }
      const codeRulesError = validateCodeRules(codeRules)
      if (codeRulesError) {
        setError(codeRulesError)
        return
      }
      payload.code_rules = codeRules
      payload.language = form.language
    }

    try {
      const saved = isEditing
        ? await updateLecturerAssignment(assignment.id, payload)
        : await createLecturerAssignment(courseId, payload, numericLimits)
      onSaved(saved)
    } catch (saveError) {
      setError(saveError.message)
    }
  }

  const section = 'space-y-4 border-t border-line pt-5 first-of-type:border-t-0 first-of-type:pt-0'
  const legend = 'mb-1 text-base font-semibold'

  return (
    <form className="space-y-5 rounded-lg border border-line bg-surface p-5" onSubmit={save}>
      <h2 className="text-lg font-semibold">{isEditing ? 'Ubah assignment' : 'Buat assignment'}</h2>
      <fieldset className={section}>
        <legend className={legend}>Assignment</legend>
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
      {!isEditing && (
        <fieldset className={section}>
          <legend className={legend}>Soal pertama</legend>
          <p className="text-sm text-muted">
            Soal pertama memakai deskripsi assignment di atas. Soal lain ditambahkan dari halaman
            Soal setelah assignment dibuat.
          </p>
          <QuestionFields
            form={form}
            limitForm={limitForm}
            onFormChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
            onLimitChange={(name, value) =>
              setLimitForm((current) => ({ ...current, [name]: value }))
            }
          />
        </fieldset>
      )}
      <div className="border-t border-line pt-5">
        <button className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover" type="submit">
          {isEditing ? 'Simpan perubahan' : 'Buat assignment'}
        </button>
      </div>
    </form>
  )
}

export default AssignmentForm
