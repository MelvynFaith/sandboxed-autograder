import { Link } from 'react-router-dom'
import { buttonClass } from './buttonClass.js'
import { cx } from './cx.js'

// `busy` disables the button while an action runs and tells assistive technology why.
export function Button({ variant = 'secondary', busy = false, className, disabled, type = 'button', ...props }) {
  return (
    <button
      aria-busy={busy || undefined}
      className={buttonClass(variant, className)}
      disabled={disabled || busy}
      type={type}
      {...props}
    />
  )
}

// A link that looks like a button, for navigation (a button would not be a link).
export function ButtonLink({ variant = 'secondary', className, ...props }) {
  return <Link className={buttonClass(variant, className)} {...props} />
}

// A button with an icon and no text: `label` is its accessible name and its tooltip.
export function IconButton({ label, variant = 'ghost', className, children, ...props }) {
  return (
    <Button
      aria-label={label}
      className={cx('min-w-9 px-0', className)}
      title={label}
      variant={variant}
      {...props}
    >
      {children}
    </Button>
  )
}
