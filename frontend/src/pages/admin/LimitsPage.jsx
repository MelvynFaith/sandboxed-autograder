import { useState } from 'react'
import { getRateLimits, rateLimitMaximums, updateRateLimits } from '../../api/admin.js'
import { Button } from '../../components/ui/Button.jsx'
import { Skeleton } from '../../components/ui/Skeleton.jsx'
import { LoadError } from './shared.jsx'
import { useResource } from './useResource.js'

const rateLimitFields = [
  {
    name: 'max_active_submissions',
    label: 'Submission aktif maksimum',
    hint: 'Jumlah submission berstatus QUEUED atau RUNNING milik satu mahasiswa pada satu assignment.',
  },
  {
    name: 'min_submission_interval_s',
    label: 'Jeda minimum antarsubmission (detik)',
    hint: 'Waktu tunggu sebelum mahasiswa dapat mengumpulkan lagi ke assignment yang sama.',
  },
  {
    name: 'max_submissions_per_assignment',
    label: 'Submission maksimum per assignment',
    hint: 'Jumlah submission satu mahasiswa ke satu assignment; yang dibatalkan tidak dihitung.',
  },
]

function toFormValues(limits) {
  return Object.fromEntries(rateLimitFields.map(({ name }) => [name, String(limits[name])]))
}

function RateLimitForm({ initialLimits }) {
  const [values, setValues] = useState(() => toFormValues(initialLimits))
  const [invalidField, setInvalidField] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    const limits = {}
    for (const { name, label } of rateLimitFields) {
      const value = values[name].trim()
      if (!/^\d+$/.test(value) || Number(value) > rateLimitMaximums[name]) {
        setInvalidField(name)
        setError(`${label} harus bilangan bulat 0 sampai ${rateLimitMaximums[name]}.`)
        event.currentTarget.elements.namedItem(name).focus()
        return
      }
      limits[name] = Number(value)
    }
    setInvalidField(null)
    setIsSaving(true)
    try {
      setValues(toFormValues(await updateRateLimits(limits)))
      setNotice('Batas laju berhasil disimpan.')
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form
      className="max-w-2xl space-y-4 rounded-lg border border-line bg-surface p-5"
      noValidate
      onSubmit={handleSubmit}
    >
      <p className="text-sm text-ink">
        Batas berlaku untuk setiap mahasiswa pada setiap assignment. Submission yang melewati batas
        ditolak.
      </p>
      {rateLimitFields.map(({ name, label, hint }) => (
        <div key={name}>
          <label className="mb-1 block font-medium" htmlFor={`rate-limit-${name}`}>
            {label}
          </label>
          <input
            aria-describedby={`rate-limit-${name}-hint`}
            aria-invalid={invalidField === name}
            className="w-full rounded-md border border-line-strong p-2"
            id={`rate-limit-${name}`}
            inputMode="numeric"
            max={rateLimitMaximums[name]}
            min="0"
            name={name}
            onChange={(event) =>
              setValues((current) => ({ ...current, [name]: event.target.value }))
            }
            required
            step="1"
            type="number"
            value={values[name]}
          />
          <p className="mt-1 text-sm text-muted" id={`rate-limit-${name}-hint`}>
            {hint} Isi 0 untuk mematikan aturan ini. Rentang 0 sampai {rateLimitMaximums[name]}.
          </p>
        </div>
      ))}
      {error && (
        <p className="text-danger" role="alert">
          {error}
        </p>
      )}
      <p aria-live="polite" className="text-sm text-success" role="status">
        {notice}
      </p>
      <Button busy={isSaving} type="submit" variant="primary">
        {isSaving ? 'Menyimpan...' : 'Simpan batas laju'}
      </Button>
    </form>
  )
}

function LimitsPage() {
  const { data, error, isLoading, retry } = useResource(getRateLimits)

  return (
    <section aria-busy={isLoading} aria-labelledby="admin-rate-limits-title" className="space-y-4">
      <h2 className="text-xl font-semibold" id="admin-rate-limits-title">
        Batas laju submission
      </h2>
      {error ? (
        <LoadError message={error} onRetry={retry} subject="batas laju" />
      ) : !data ? (
        <div aria-busy="true">
          <p className="sr-only">Memuat batas laju...</p>
          <Skeleton className="h-48 w-full max-w-2xl" />
        </div>
      ) : (
        <RateLimitForm initialLimits={data} />
      )}
    </section>
  )
}


export default LimitsPage
