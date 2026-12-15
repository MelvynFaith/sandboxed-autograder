import { useId } from 'react'
import FocusTrapDialog from './FocusTrapDialog.jsx'

// "Are you sure" for a deletion. Naming what is deleted (`subject`) and what follows from it
// (`consequence`) makes the question about this thing and not "the row I clicked". Focus starts on
// Batal, the safe answer; while the deletion runs (`isBusy`) the dialog cannot be dismissed.
function ConfirmDeleteDialog({
  consequence = 'Data yang dihapus tidak dapat dipulihkan.',
  isBusy = false,
  onConfirm,
  onDismiss,
  returnFocusRef,
  subject,
}) {
  const titleId = useId()

  return (
    <FocusTrapDialog
      labelledBy={titleId}
      onDismiss={isBusy ? undefined : onDismiss}
      returnFocusRef={returnFocusRef}
    >
      <h2 className="text-lg font-semibold" id={titleId}>
        {subject ? `Konfirmasi penghapusan ${subject}` : 'Konfirmasi penghapusan'}
      </h2>
      <p>{consequence}</p>
      <div className="flex gap-3">
        <button
          className="rounded-md bg-danger-solid px-4 py-2 text-white disabled:opacity-60"
          disabled={isBusy}
          onClick={onConfirm}
          type="button"
        >
          Hapus
        </button>
        <button
          className="rounded-md border border-line-strong px-4 py-2 disabled:opacity-60"
          data-dialog-initial-focus
          disabled={isBusy}
          onClick={onDismiss}
          type="button"
        >
          Batal
        </button>
      </div>
    </FocusTrapDialog>
  )
}

export default ConfirmDeleteDialog
