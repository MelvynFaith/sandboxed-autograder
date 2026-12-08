import { useId } from 'react'
import FocusTrapDialog from './FocusTrapDialog.jsx'

// Asks before a queued submission is cancelled: a cancelled submission is never graded and its place in
// the queue is gone. Every screen that cancels uses this one, so the question and the buttons are the
// same everywhere.
function CancelSubmissionDialog({ assignmentTitle, isCancelling, onCancel, onDismiss, returnFocusRef }) {
  const titleId = useId()

  return (
    <FocusTrapDialog
      labelledBy={titleId}
      onDismiss={isCancelling ? undefined : onDismiss}
      returnFocusRef={returnFocusRef}
    >
      <h2 className="text-lg font-semibold" id={titleId}>
        Konfirmasi pembatalan submission {assignmentTitle}
      </h2>
      <p className="text-sm text-attention">
        Batalkan submission ini? Submission yang dibatalkan tidak akan dinilai.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-md bg-danger-solid px-4 py-2 font-medium text-white hover:bg-danger-solid-hover disabled:opacity-60"
          disabled={isCancelling}
          onClick={onCancel}
          type="button"
        >
          {isCancelling ? 'Membatalkan...' : 'Ya, batalkan'}
        </button>
        <button
          className="rounded-md border border-line-strong bg-surface px-4 py-2 font-medium disabled:opacity-60"
          data-dialog-initial-focus
          disabled={isCancelling}
          onClick={onDismiss}
          type="button"
        >
          Tidak
        </button>
      </div>
    </FocusTrapDialog>
  )
}

export default CancelSubmissionDialog
