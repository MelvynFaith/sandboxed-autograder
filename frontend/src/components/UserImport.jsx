import { useEffect, useRef, useState } from 'react'
import {
  credentialsCsv,
  downloadTextFile,
  importUsersCsv,
  userImportTemplate,
} from '../api/userImport.js'
import { copyText } from './clipboard.js'

const MAX_CSV_SIZE = 1024 * 1024

const roleNames = { STUDENT: 'Mahasiswa', LECTURER: 'Dosen' }

function ProblemList({ title, children }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-6 text-muted">{children}</ul>
    </div>
  )
}

// Creates accounts from a CSV file. The server answers with a one-time password for each new account
// and never shows it again, so this component keeps the answer in memory only, offers it as a file,
// and drops it when the administrator says so or leaves the page.
function UserImport({ onImported }) {
  const [file, setFile] = useState(null)
  const [isImporting, setIsImporting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [saved, setSaved] = useState(false)
  const [copyState, setCopyState] = useState('')
  const fileInput = useRef(null)

  const holdsPasswords = result !== null && result.created.length > 0 && !saved
  useEffect(() => {
    if (!holdsPasswords) return undefined
    // The browser's own wording is shown: a page cannot set the text.
    const warn = (event) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [holdsPasswords])

  async function submit(event) {
    event.preventDefault()
    if (!file) return
    setError('')
    setResult(null)
    setSaved(false)
    setCopyState('')
    setIsImporting(true)
    try {
      const imported = await importUsersCsv(await file.text())
      setResult(imported)
      setFile(null)
      if (fileInput.current) fileInput.current.value = ''
      if (imported.created.length > 0) await onImported()
    } catch (importError) {
      setError(importError.message)
    } finally {
      setIsImporting(false)
    }
  }

  function download() {
    downloadTextFile('akun-baru.csv', credentialsCsv(result.created))
    setSaved(true)
  }

  async function copyAll() {
    const text = result.created.map((u) => `${u.email}\t${u.password}`).join('\n')
    try {
      await copyText(text)
      setCopyState('Tersalin ke clipboard.')
    } catch {
      setCopyState('Gagal menyalin; unduh berkas CSV.')
    }
  }

  const problems = result ? result.alreadyExists.length + result.invalid.length : 0

  return (
    <section aria-labelledby="admin-import-title" className="space-y-4">
      <h2 className="text-xl font-semibold" id="admin-import-title">
        Impor akun dari CSV
      </h2>
      <form className="space-y-3 rounded-md border border-line bg-surface p-4" onSubmit={submit}>
        <p className="text-sm text-muted" id="user-import-help">
          Berkas CSV dengan baris pertama berisi kolom{' '}
          <code className="rounded bg-inset px-1 font-mono text-xs text-ink">name</code> dan{' '}
          <code className="rounded bg-inset px-1 font-mono text-xs text-ink">email</code>, dan boleh{' '}
          <code className="rounded bg-inset px-1 font-mono text-xs text-ink">role</code> (kosong atau
          mahasiswa untuk mahasiswa, dosen untuk dosen). Setiap akun baru mendapat kata sandi sementara
          acak yang hanya ditampilkan sekali, dan pemiliknya wajib menggantinya saat masuk pertama
          kali. Email yang sudah punya akun tidak diubah. Maksimal 200 baris dan 1 MiB.{' '}
          <button
            className="font-medium text-link underline"
            onClick={() => downloadTextFile('contoh-impor-akun.csv', userImportTemplate)}
            type="button"
          >
            Unduh contoh berkas
          </button>
        </p>
        <label className="block">
          <span className="mb-1 block font-medium">Berkas CSV</span>
          <input
            accept=".csv,text/csv"
            aria-describedby="user-import-help"
            className="block w-full min-w-0 rounded-md border border-line-strong p-2 file:mr-3 file:rounded-md file:border-0 file:bg-inset file:px-3 file:py-1 file:font-medium file:text-ink"
            onChange={(event) => {
              const selected = event.target.files?.[0] ?? null
              setError('')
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
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <button
          className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          disabled={!file || isImporting}
          type="submit"
        >
          {isImporting ? 'Membuat akun...' : 'Impor akun'}
        </button>
      </form>

      {result && (
        <div className="space-y-4 rounded-md border border-line bg-surface p-4 text-sm" role="status">
          <p>
            {result.created.length} akun dibuat, {result.alreadyExists.length} sudah ada
            {result.invalid.length > 0 ? `, ${result.invalid.length} baris ditolak.` : '.'}
          </p>

          {result.created.length > 0 && (
            <div className="space-y-3">
              <p className="rounded-md bg-attention-tint p-3 text-attention">
                Kata sandi sementara ini hanya ditampilkan sekali dan tidak dapat dilihat lagi, bahkan
                oleh administrator. Unduh atau salin sekarang, lalu bagikan ke masing-masing pemilik
                akun lewat saluran yang aman.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="rounded-md bg-accent px-3 py-1.5 font-medium text-white hover:bg-accent-hover"
                  onClick={download}
                  type="button"
                >
                  Unduh CSV
                </button>
                <button
                  className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
                  onClick={copyAll}
                  type="button"
                >
                  Salin semua
                </button>
                <button
                  className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
                  onClick={() => setResult(null)}
                  type="button"
                >
                  Hapus dari layar
                </button>
                <span aria-live="polite" className="text-muted">
                  {copyState}
                  {saved && !copyState ? 'Berkas sudah diunduh.' : ''}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[32rem] text-left">
                  <caption className="sr-only">Akun baru dan kata sandi sementaranya</caption>
                  <thead className="border-b border-line text-muted">
                    <tr>
                      <th className="py-2 pr-3 font-medium" scope="col">Nama</th>
                      <th className="py-2 pr-3 font-medium" scope="col">Email</th>
                      <th className="py-2 pr-3 font-medium" scope="col">Peran</th>
                      <th className="py-2 font-medium" scope="col">Kata sandi sementara</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.created.map((account) => (
                      <tr className="border-b border-line last:border-0" key={account.email}>
                        <td className="py-2 pr-3">{account.name}</td>
                        <td className="break-all py-2 pr-3">{account.email}</td>
                        <td className="py-2 pr-3">{roleNames[account.role]}</td>
                        <td className="py-2 font-mono">{account.password}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {problems > 0 && (
            <div className="space-y-3">
              {result.alreadyExists.length > 0 && (
                <ProblemList title="Sudah punya akun (tidak diubah):">
                  {result.alreadyExists.map((email) => <li key={email}>{email}</li>)}
                </ProblemList>
              )}
              {result.invalid.length > 0 && (
                <ProblemList title="Baris ditolak (perbaiki lalu impor lagi):">
                  {result.invalid.map((row) => (
                    <li key={row.line}>Baris {row.line}: {row.message}</li>
                  ))}
                </ProblemList>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export default UserImport
