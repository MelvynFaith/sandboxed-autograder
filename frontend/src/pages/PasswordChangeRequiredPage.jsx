import { useState } from 'react'
import AuthShell from '../components/AuthShell.jsx'
import { useAuth } from '../context/useAuth.js'

const MIN_PASSWORD_LENGTH = 8

// Shown instead of every other page while the account still has the one-time password an administrator
// handed out. The server refuses everything else until the password is changed, so this page is the way
// forward, not the lock. Changing the password signs the user out; they sign in again with the new one.
function PasswordChangeRequiredPage() {
  const { user, changePassword, logout } = useAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repeatPassword, setRepeatPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`Kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`)
      return
    }
    if (newPassword !== repeatPassword) {
      setError('Pengulangan kata sandi baru tidak sama.')
      return
    }
    if (newPassword === currentPassword) {
      setError('Kata sandi baru harus berbeda dari kata sandi sementara.')
      return
    }
    setIsSubmitting(true)
    try {
      await changePassword(currentPassword, newPassword)
    } catch (changeError) {
      setError(changeError.message)
      setIsSubmitting(false)
    }
  }

  async function handleLogout() {
    try {
      await logout()
    } catch {
      // The local session is gone either way; the login page says so.
    }
  }

  return (
    <AuthShell
      subtitle={`Halo, ${user.nama}. Ganti kata sandi sementara dari administrator sebelum melanjutkan.`}
      title="Ganti kata sandi"
    >
      <form className="mt-6 space-y-4 rounded-lg border border-line bg-surface p-5" onSubmit={handleSubmit}>
        <div>
          <label className="mb-1 block font-medium" htmlFor="temporary-password">
            Kata sandi sementara
          </label>
          <input
            autoComplete="current-password"
            className="w-full rounded-md border border-line-strong bg-surface px-3 py-2 font-mono"
            id="temporary-password"
            name="temporary-password"
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
            type="password"
            value={currentPassword}
          />
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="new-password">
            Kata sandi baru
          </label>
          <input
            aria-describedby="new-password-help"
            autoComplete="new-password"
            className="w-full rounded-md border border-line-strong bg-surface px-3 py-2"
            id="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            name="new-password"
            onChange={(event) => setNewPassword(event.target.value)}
            required
            type="password"
            value={newPassword}
          />
          <p className="mt-1 text-sm text-muted" id="new-password-help">
            Minimal {MIN_PASSWORD_LENGTH} karakter, berbeda dari kata sandi sementara, bukan kata sandi
            yang umum, dan bukan nama atau email Anda.
          </p>
        </div>
        <div>
          <label className="mb-1 block font-medium" htmlFor="repeat-password">
            Ulangi kata sandi baru
          </label>
          <input
            autoComplete="new-password"
            className="w-full rounded-md border border-line-strong bg-surface px-3 py-2"
            id="repeat-password"
            name="repeat-password"
            onChange={(event) => setRepeatPassword(event.target.value)}
            required
            type="password"
            value={repeatPassword}
          />
        </div>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <button
          className="w-full rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? 'Menyimpan...' : 'Simpan kata sandi baru'}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-muted">
        Setelah disimpan, Anda masuk lagi dengan kata sandi baru.{' '}
        <button className="font-medium text-link underline" onClick={handleLogout} type="button">
          Keluar
        </button>
      </p>
    </AuthShell>
  )
}

export default PasswordChangeRequiredPage
