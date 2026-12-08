import { BlockedMarkIcon, FailMarkIcon, PassMarkIcon, TimeMarkIcon, WarnMarkIcon } from './icons.js'
import { verdictLabel, verdictMarks, verdictStyles } from './status.js'

// "Pita uji": one cell per test case, in the order the sandbox runs them. It is the picture of a
// grading run: while it runs the cells fill one by one, and in a report each cell carries the verdict of
// its test. The colour is never alone: every verdict has a mark of its own, and every cell has a text for
// assistive technology. A hidden test shows the same verdict with a dashed edge, and nothing else about it.
const marks = {
  pass: PassMarkIcon,
  fail: FailMarkIcon,
  time: TimeMarkIcon,
  warn: WarnMarkIcon,
  blocked: BlockedMarkIcon,
}

const cell =
  'inline-flex size-[1.375rem] items-center justify-center rounded-[0.3125rem] border border-current/35'

// The finished test cases of a report. `results` are the rows of the report ({ verdict, hidden }).
export function ResultStrip({ results }) {
  if (results.length === 0) {
    return null
  }
  return (
    <ol aria-label="Hasil per test case" className="flex flex-wrap gap-1">
      {results.map((result, index) => {
        const Mark = marks[verdictMarks[result.verdict]] ?? WarnMarkIcon
        const text = `Test ${index + 1}: ${verdictLabel(result.verdict)}${result.hidden ? ' (tersembunyi)' : ''}`
        return (
          <li
            className={`${cell} ${verdictStyles[result.verdict] ?? 'bg-raised text-ink'} ${result.hidden ? 'border-dashed' : ''}`}
            key={result.testCaseId ?? `hidden-${index}`}
            title={text}
          >
            <Mark size={12} strokeWidth={2} />
            <span className="sr-only">{text}</span>
          </li>
        )
      })}
    </ol>
  )
}

// A run in progress: `current` tests have finished of `total`, the next one is the one running. The
// verdicts are not known until the report exists, so a finished cell is only marked as done.
export function LiveStrip({ current, total, running }) {
  return (
    <div
      aria-label="Progress pengujian"
      aria-valuemax={total}
      aria-valuemin={0}
      aria-valuenow={current}
      className="flex flex-wrap gap-1"
      role="progressbar"
    >
      {Array.from({ length: total }, (_, index) => {
        let state = 'border-line-strong text-muted'
        if (index < current) {
          state = 'border-current/35 bg-accent-tint text-link'
        } else if (running && index === current) {
          state = 'border-link text-link motion-safe:animate-pulse'
        }
        return (
          <span aria-hidden="true" className={`${cell} ${state}`} key={index}>
            {index < current && <PassMarkIcon size={12} strokeWidth={2} />}
          </span>
        )
      })}
    </div>
  )
}
