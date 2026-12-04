import { kindLabels } from '../api/assignmentSchedule.js'

// Says that an assignment does not count toward the grade. A graded assignment needs no badge, so it
// renders nothing; a practice assignment (latihan) and a pre-test say so and what limits them.
function KindBadge({ assignment }) {
  if (assignment.kind === 'GRADED' || !assignment.kind) {
    return null
  }
  const detail =
    assignment.kind === 'PRETEST' && assignment.maxAttempts
      ? `maks. ${assignment.maxAttempts} percobaan, tidak dinilai`
      : 'tidak dinilai'
  return (
    <span className="w-fit rounded-md bg-accent-tint px-2 py-0.5 text-xs font-medium text-link">
      {kindLabels[assignment.kind]} · {detail}
    </span>
  )
}

export default KindBadge
