import { useId } from 'react'
import FocusTrapDialog from '../../components/FocusTrapDialog.jsx'
import { Button } from '../../components/ui/Button.jsx'

// Asks before a student is taken out of a Course. Naming the student and the Course makes the question
// about this person and not "the row I clicked". Their submissions stay; they lose access to the
// Course's assignments.
function RemoveEnrollmentDialog({ courseName, isRemoving, onConfirm, onDismiss, returnFocusRef, student }) {
  const titleId = useId()

  return (
    <FocusTrapDialog
      labelledBy={titleId}
      onDismiss={isRemoving ? undefined : onDismiss}
      returnFocusRef={returnFocusRef}
    >
      <h2 className="text-lg font-semibold" id={titleId}>
        Konfirmasi mengeluarkan {student.name}
      </h2>
      <p className="text-sm text-attention">
        Keluarkan {student.name} ({student.email}) dari {courseName}? Mahasiswa ini tidak lagi melihat
        assignment Course ini. Submission yang sudah dikirim tetap tersimpan.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button busy={isRemoving} onClick={onConfirm} variant="danger">
          {isRemoving ? 'Mengeluarkan...' : 'Ya, keluarkan'}
        </Button>
        <Button data-dialog-initial-focus disabled={isRemoving} onClick={onDismiss}>
          Tidak
        </Button>
      </div>
    </FocusTrapDialog>
  )
}

export default RemoveEnrollmentDialog
