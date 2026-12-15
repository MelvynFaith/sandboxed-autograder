import { useRef, useState } from 'react'
import { importEnrollmentsCsv } from '../api/courses.js'

const MAX_CSV_SIZE = 1024 * 1024

function ProblemList({ title, children }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-6 text-muted">{children}</ul>
    </div>
  )
}

// Enrolls the students of a CSV file into a Course. The file only says who belongs to the Course:
// every student registers an account first, so the result names the addresses that have none.
function EnrollmentImport({ courseId, onImported, setError }) {
  const [file, setFile] = useState(null)
  const [isImporting, setIsImporting] = useState(false)
  const [result, setResult] = useState(null)
  const fileInput = useRef(null)

  async function submit(event) {
    event.preventDefault()
    if (!file) return
    setError('')
    setResult(null)
    setIsImporting(true)
    try {
      const imported = await importEnrollmentsCsv(courseId, await file.text())
      setResult(imported)
      setFile(null)
      if (fileInput.current) fileInput.current.value = ''
      await onImported()
    } catch (importError) {
      setError(importError.message)
    } finally {
      setIsImporting(false)
    }
  }

  const problems = result
    ? result.notFound.length + result.notStudent.length + result.invalid.length
    : 0

  return (
    <details className="mt-4 rounded-md border border-line bg-canvas p-4">
      <summary className="cursor-pointer font-medium">Impor mahasiswa dari CSV</summary>
      <form className="mt-3 space-y-3" onSubmit={submit}>
        <p className="text-sm text-muted" id="enrollment-csv-help">
          Berkas CSV dengan baris pertama berisi kolom <code className="rounded bg-inset px-1 font-mono text-xs text-ink">email</code>;
          kolom lain diabaikan. Mahasiswa harus sudah mendaftar akun. Maksimal 500 baris dan 1 MiB.
        </p>
        <label className="block">
          <span className="mb-1 block font-medium">Berkas CSV</span>
          <input
            accept=".csv,text/csv"
            aria-describedby="enrollment-csv-help"
            className="block w-full min-w-0 rounded-md border border-line-strong p-2 file:mr-3 file:rounded-md file:border-0 file:bg-inset file:px-3 file:py-1 file:font-medium file:text-ink"
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null
              setError('')
              setResult(null)
              if (selected && selected.size > MAX_CSV_SIZE) {
                event.target.value = ''
                setFile(null)
                setError('Berkas CSV maksimal 1 MiB.')
                return
              }
              setFile(selected)
            }}
            ref={fileInput}
            type="file"
          />
        </label>
        <button
          className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          disabled={!file || isImporting}
          type="submit"
        >
          {isImporting ? 'Mengimpor CSV...' : 'Impor CSV'}
        </button>
      </form>
      {result && (
        <div className="mt-4 space-y-3 text-sm" role="status">
          <p>
            {result.enrolled} mahasiswa didaftarkan, {result.alreadyEnrolled} sudah terdaftar
            {problems > 0 ? `, ${problems} baris perlu diperiksa.` : '.'}
          </p>
          {result.notFound.length > 0 && (
            <ProblemList title="Belum punya akun (minta mahasiswa mendaftar, lalu impor lagi):">
              {result.notFound.map((email) => <li key={email}>{email}</li>)}
            </ProblemList>
          )}
          {result.notStudent.length > 0 && (
            <ProblemList title="Akun bukan mahasiswa (dilewati):">
              {result.notStudent.map((email) => <li key={email}>{email}</li>)}
            </ProblemList>
          )}
          {result.invalid.length > 0 && (
            <ProblemList title="Bukan alamat email:">
              {result.invalid.map((row) => (
                <li key={row.line}>Baris {row.line}: {row.value || '(kosong)'}</li>
              ))}
            </ProblemList>
          )}
        </div>
      )}
    </details>
  )
}

export default EnrollmentImport
