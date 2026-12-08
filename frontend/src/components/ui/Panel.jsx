import { cx } from './cx.js'

// A bordered block on the sheet. Flat: a 1 px edge, no shadow (shadow is for layers that float).
function Panel({ as: Tag = 'section', className, ...props }) {
  return <Tag className={cx('rounded-lg border border-line bg-surface', className)} {...props} />
}

export default Panel
