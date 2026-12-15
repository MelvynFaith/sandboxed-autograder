import { useId } from 'react'
import FocusTrapDialog from '../../components/FocusTrapDialog.jsx'
import { Button } from '../../components/ui/Button.jsx'
import { roleLabels } from './constants.js'

// Asks before a role changes: it changes what the user may do, and the user's refresh tokens are
// revoked (FR-19), so they sign in again. The old and the new role are named so it is clear which way.
function ChangeRoleDialog({ error, isChanging, onConfirm, onDismiss, role, user }) {
  const titleId = useId()

  return (
    <FocusTrapDialog labelledBy={titleId} onDismiss={isChanging ? undefined : onDismiss}>
      <h2 className="text-lg font-semibold" id={titleId}>
        Konfirmasi ubah peran {user.name}
      </h2>
      <p className="text-sm text-attention">
        Ubah peran {user.name} dari {roleLabels[user.role]} menjadi {roleLabels[role]}? Hak akses
        berubah seketika dan sesi login-nya dicabut, jadi pengguna harus masuk lagi.
      </p>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button busy={isChanging} onClick={onConfirm} variant="primary">
          {isChanging ? 'Mengubah...' : 'Ya, ubah peran'}
        </Button>
        <Button data-dialog-initial-focus disabled={isChanging} onClick={onDismiss}>
          Batal
        </Button>
      </div>
    </FocusTrapDialog>
  )
}

export default ChangeRoleDialog
