import { useState } from 'react'
import { setUserDisabled } from '../api/admin.js'
import FocusTrapDialog from './FocusTrapDialog.jsx'

// Asks before an account is disabled, because the user is signed out everywhere at once. Enabling an
// account again needs no question and does not use this dialog.
function DisableAccountDialog({ onClose, onDisabled, user }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  async function disable() {
    setError('')
    setWorking(true)
    try {
      onDisabled(await setUserDisabled(user.id, true))
      onClose()
    } catch (disableError) {
      setError(disableError.message)
      setWorking(false)
    }
  }

  return (
    <FocusTrapDialog labelledBy="disable-account-title" onDismiss={working ? undefined : onClose}>
      <h2 className="text-lg font-semibold" id="disable-account-title">
        Nonaktifkan akun {user.name}?
      </h2>
      <p>
        Pengguna tidak dapat masuk dan semua sesi login-nya berakhir. Data, nilai, dan submission
        tidak dihapus. Akun dapat diaktifkan kembali kapan saja.
      </p>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button
          className="rounded-md bg-danger-solid px-4 py-2 text-white disabled:opacity-60"
          disabled={working}
          onClick={disable}
          type="button"
        >
          {working ? 'Menonaktifkan...' : 'Nonaktifkan akun'}
        </button>
        <button
          className="rounded-md border border-line-strong px-4 py-2"
          data-dialog-initial-focus
          disabled={working}
          onClick={onClose}
          type="button"
        >
          Batal
        </button>
      </div>
    </FocusTrapDialog>
  )
}

export default DisableAccountDialog
