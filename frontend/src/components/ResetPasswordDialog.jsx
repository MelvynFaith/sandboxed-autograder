import { useEffect, useRef, useState } from 'react'
import { resetUserPassword } from '../api/admin.js'
import { copyText } from './clipboard.js'
import FocusTrapDialog from './FocusTrapDialog.jsx'

// Gives a user who forgot their password a new one-time password. It asks first, because the old
// password stops working at once and the user is signed out everywhere. The new password comes back once:
// this dialog keeps it in memory only and drops it when it closes.
function ResetPasswordDialog({ onClose, onReset, user }) {
  const [step, setStep] = useState('confirm')
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [copyState, setCopyState] = useState('')
  const closeButton = useRef(null)

  useEffect(() => {
    // The confirm buttons are gone once the password shows, so keep the focus inside the dialog.
    if (step === 'done') closeButton.current?.focus()
  }, [step])

  async function reset() {
    setError('')
    setStep('working')
    try {
      const result = await resetUserPassword(user.id)
      setPassword(result.password)
      setStep('done')
      onReset(result.user)
    } catch (resetError) {
      setError(resetError.message)
      setStep('confirm')
    }
  }

  async function copy() {
    try {
      await copyText(password)
      setCopyState('Tersalin ke clipboard.')
    } catch {
      setCopyState('Gagal menyalin; salin teksnya secara manual.')
    }
  }

  return (
    <FocusTrapDialog labelledBy="reset-password-title" onDismiss={step === 'working' ? undefined : onClose}>
      {step === 'done' ? (
        <>
          <h2 className="text-lg font-semibold" id="reset-password-title">
            Kata sandi sementara untuk {user.name}
          </h2>
          <p className="break-all text-sm text-muted">{user.email}</p>
          <p
            className="rounded-md border border-line-strong bg-inset p-3 text-center font-mono text-lg tracking-wide"
            data-testid="one-time-password"
          >
            {password}
          </p>
          <p className="rounded-md bg-attention-tint p-3 text-sm text-attention">
            Kata sandi ini hanya ditampilkan sekali dan tidak dapat dilihat lagi. Berikan kepada
            pemilik akun lewat saluran yang aman. Ia wajib menggantinya saat masuk.
          </p>
          <p aria-live="polite" className="text-sm text-muted">{copyState}</p>
          <div className="flex gap-3">
            <button
              className="rounded-md border border-line-strong px-4 py-2"
              onClick={copy}
              type="button"
            >
              Salin
            </button>
            <button
              className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover"
              onClick={onClose}
              ref={closeButton}
              type="button"
            >
              Selesai
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 className="text-lg font-semibold" id="reset-password-title">
            Reset kata sandi {user.name}?
          </h2>
          <p>
            Pengguna mendapat kata sandi sementara yang baru. Kata sandi lama berhenti berlaku dan
            semua sesi login pengguna ini berakhir.
          </p>
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <button
              className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
              disabled={step === 'working'}
              onClick={reset}
              type="button"
            >
              {step === 'working' ? 'Mereset...' : 'Reset kata sandi'}
            </button>
            <button
              className="rounded-md border border-line-strong px-4 py-2"
              data-dialog-initial-focus
              disabled={step === 'working'}
              onClick={onClose}
              type="button"
            >
              Batal
            </button>
          </div>
        </>
      )}
    </FocusTrapDialog>
  )
}

export default ResetPasswordDialog
