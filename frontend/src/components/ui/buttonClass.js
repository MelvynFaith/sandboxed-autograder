import { cx } from './cx.js'

// The main action of a screen is near black (near white in dark), the rest outlined; the accent is
// kept for data and status. `danger` is for an action that deletes or cannot be undone.
const variants = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border border-line-strong bg-surface text-ink hover:bg-inset',
  danger: 'bg-danger-solid text-white hover:bg-danger-solid-hover',
  ghost: 'text-muted hover:bg-raised hover:text-ink',
}

const base =
  'inline-flex items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium transition-colors ' +
  'disabled:pointer-events-none disabled:opacity-60'

export function buttonClass(variant = 'secondary', className) {
  return cx(base, variants[variant], className)
}
