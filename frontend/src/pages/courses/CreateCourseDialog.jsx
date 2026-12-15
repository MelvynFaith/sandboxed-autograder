import { useId, useState } from 'react'
import FocusTrapDialog from '../../components/FocusTrapDialog.jsx'
import { Button } from '../../components/ui/Button.jsx'

const emptyForm = { name: '', code: '', term: '', lecturerEmail: '' }
const inputClass = 'mt-1 block w-full min-w-0 rounded-md border border-line-strong bg-surface p-2'

// The form that creates a Course, in a dialog so the page itself is only the list and the detail. A
// lecturer is the lecturer of the Course they create; an administrator names the lecturer by email.
// Problems stay inside the dialog (next to the field), not on the page behind the scrim.
// `onCreate` rejects with the server's message when the Course cannot be created.
function CreateCourseDialog({ isAdmin, onCreate, onDismiss, returnFocusRef }) {
  const titleId = useId()
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const field = (name) => ({
    onChange: (event) => setForm((current) => ({ ...current, [name]: event.target.value })),
    value: form[name],
  })

  async function submit(event) {
    event.preventDefault()
    setError('')
    const course = {
      name: form.name.trim(),
      code: form.code.trim(),
      term: form.term.trim(),
      lecturerEmail: form.lecturerEmail.trim(),
    }
    if (!course.name || !course.code || !course.term) {
      setError('Nama Course, kode, dan term wajib diisi.')
      return
    }
    if (isAdmin && !course.lecturerEmail) {
      setError('Email dosen pengampu wajib diisi.')
      return
    }
    if (isAdmin && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(course.lecturerEmail)) {
      setError('Format email dosen pengampu tidak valid.')
      return
    }
    setIsSaving(true)
    try {
      await onCreate(course)
    } catch (createError) {
      setError(createError.message)
      setIsSaving(false)
    }
  }

  return (
    <FocusTrapDialog
      labelledBy={titleId}
      onDismiss={isSaving ? undefined : onDismiss}
      returnFocusRef={returnFocusRef}
    >
      <h2 className="text-lg font-semibold" id={titleId}>
        Buat Course baru
      </h2>
      <form className="space-y-4" onSubmit={submit}>
        <label className="block text-sm font-medium text-ink">
          Nama
          <input className={inputClass} data-dialog-initial-focus {...field('name')} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-ink">
            Kode
            <input className={inputClass} {...field('code')} />
          </label>
          <label className="block text-sm font-medium text-ink">
            Term
            <input className={inputClass} {...field('term')} />
          </label>
        </div>
        {isAdmin && (
          <label className="block text-sm font-medium text-ink">
            Email dosen pengampu
            <input
              autoComplete="email"
              className={inputClass}
              required
              type="email"
              {...field('lecturerEmail')}
            />
          </label>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button busy={isSaving} type="submit" variant="primary">
            Simpan Course
          </Button>
          <Button disabled={isSaving} onClick={onDismiss}>
            Batal
          </Button>
        </div>
      </form>
    </FocusTrapDialog>
  )
}

export default CreateCourseDialog
