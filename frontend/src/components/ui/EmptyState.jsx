import { EmptyIcon } from '../icons.js'
import { cx } from './cx.js'

// Nothing to show yet: one sentence about why and, when there is one, the action that fixes it.
// No illustration. It is a plain block, not a live region: a screen that is still loading shows a
// Skeleton instead, so this never flashes before the data arrives.
function EmptyState({ title, children, action, className }) {
  return (
    <div
      className={cx(
        'flex flex-col items-center gap-2 rounded-lg border border-dashed border-line px-6 py-10 text-center',
        className,
      )}
    >
      <EmptyIcon className="text-muted" size={20} />
      <p className="font-medium">{title}</p>
      {children && <p className="max-w-prose text-sm text-muted">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export default EmptyState
