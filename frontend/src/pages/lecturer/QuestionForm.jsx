import { useEffect, useState } from 'react'
import { parseNames, validateCodeRules } from '../../api/codeRules.js'
import {
  createQuestion,
  getQuestionResourceLimit,
  updateQuestion,
  updateQuestionResourceLimit,
} from '../../api/questions.js'
import {
  emptyLimits,
  emptyQuestionForm,
  limitsToForm,
  questionToForm,
  validateResourceLimits,
} from './assignmentFields.js'
import DescriptionField from './DescriptionField.jsx'
import QuestionFields from './QuestionFields.jsx'

// Creates a question of `assignmentId`, or changes `question`: its title, statement, language, code
// rules and resource limits. The limits of an existing question are read first, so the form never
// saves over values it has not shown.
function QuestionForm({ assignmentId, question, onCancel, onSaved, setError, setSuccess }) {
  const isEditing = Boolean(question)
  const questionId = question?.id ?? null
  const [form, setForm] = useState(() => (
    isEditing
      ? { title: question.title, description: question.description, ...questionToForm(question) }
      : { title: '', description: '', ...emptyQuestionForm }
  ))
  const [limitForm, setLimitForm] = useState(emptyLimits)
  const [limitsLoading, setLimitsLoading] = useState(isEditing)
  const [limitsError, setLimitsError] = useState('')

  useEffect(() => {
    if (questionId === null) return undefined
    let isCurrent = true
    getQuestionResourceLimit(questionId)
      .then((limits) => {
        if (isCurrent) setLimitForm(limitsToForm(limits))
      })
      .catch((loadError) => {
        if (isCurrent) setLimitsError(loadError.message)
      })
      .finally(() => {
        if (isCurrent) setLimitsLoading(false)
      })
    return () => {
      isCurrent = false
    }
  }, [questionId])

  function handleChange(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    if (!form.title.trim() || !form.description.trim()) {
      setError('Judul dan deskripsi soal wajib diisi.')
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
    const numericLimits = Object.fromEntries(
      Object.entries(limitForm).map(([name, value]) => [name, Number(value)]),
    )
    const limitError = validateResourceLimits(numericLimits)
    if (limitError) {
      setError(limitError)
      return
    }

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      language: form.language,
      code_rules: codeRules,
    }
    try {
      const saved = isEditing
        ? await updateQuestion(questionId, payload)
        : await createQuestion(assignmentId, payload, numericLimits)
      if (isEditing) {
        await updateQuestionResourceLimit(questionId, numericLimits)
      }
      onSaved(saved, isEditing ? 'Soal berhasil diperbarui.' : 'Soal berhasil ditambahkan.')
    } catch (saveError) {
      setError(saveError.message)
      // A refused language change must not stay in the select, or it looks as if it were pending.
      if (isEditing && saveError.status === 409) {
        setForm((current) => ({ ...current, ...questionToForm(question) }))
      }
    }
  }

  const section = 'space-y-4 border-t border-line pt-5 first-of-type:border-t-0 first-of-type:pt-0'

  return (
    <form className="space-y-5 rounded-lg border border-line bg-surface p-5" onSubmit={save}>
      <h3 className="text-lg font-semibold">{isEditing ? 'Ubah soal' : 'Tambah soal'}</h3>
      {limitsError && (
        <p className="text-sm text-danger" role="alert">
          Gagal memuat batas sumber daya: {limitsError}
        </p>
      )}
      <fieldset className={section}>
        <legend className="mb-1 text-base font-semibold">Soal</legend>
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
      <QuestionFields
        form={form}
        limitForm={limitForm}
        onFormChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
        onLimitChange={(name, value) =>
          setLimitForm((current) => ({ ...current, [name]: value }))
        }
      />
      <div className="flex flex-wrap gap-3 border-t border-line pt-5">
        <button
          className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          disabled={limitsLoading}
          type="submit"
        >
          {limitsLoading ? 'Memuat batas...' : isEditing ? 'Simpan soal' : 'Tambah soal'}
        </button>
        <button
          className="rounded-md border border-line-strong px-4 py-2 hover:bg-raised"
          onClick={onCancel}
          type="button"
        >
          Batal
        </button>
      </div>
    </form>
  )
}

export default QuestionForm
