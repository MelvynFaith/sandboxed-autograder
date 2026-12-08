import { useEffect, useLayoutEffect, useRef } from 'react'

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

// `variant="sheet"` is a panel that slides in from the left edge (the phone menu); a click on the
// scrim beside it dismisses it. `variant="palette"` is a wide panel near the top (the command palette),
// also dismissed by a click on the scrim. `variant="drawer"` is a tall panel on the right edge for a
// form (a question); a click on the scrim does not dismiss it, so a stray click cannot throw away what was
// typed (Escape still does: the caller decides what it asks first). The default is a centred card.
function FocusTrapDialog({ labelledBy, onDismiss, returnFocusRef, variant = 'center', children }) {
  const dialogRef = useRef(null)
  const onDismissRef = useRef(onDismiss)

  // A layout effect, not a passive one: it runs in the same commit that puts the new content on the
  // screen, so Escape pressed right after a dialog changes state (for example once a running action
  // finishes and the dialog may be dismissed again) never reaches a stale onDismiss.
  useLayoutEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  useEffect(() => {
    const previouslyFocused = returnFocusRef?.current ?? document.activeElement
    const dialog = dialogRef.current
    const initialFocus =
      dialog?.querySelector('[data-dialog-initial-focus]') ??
      dialog?.querySelector(focusableSelector) ??
      dialog

    initialFocus?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (onDismissRef.current) {
          event.preventDefault()
          onDismissRef.current()
        }
        return
      }

      if (event.key !== 'Tab' || !dialog) {
        return
      }

      const focusable = [...dialog.querySelectorAll(focusableSelector)]
      if (focusable.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) {
        previouslyFocused.focus()
      }
    }
  }, [returnFocusRef])

  if (variant === 'palette') {
    return (
      <div
        aria-labelledby={labelledBy}
        aria-modal="true"
        className="fixed inset-0 z-30 flex items-start justify-center bg-scrim p-4 pt-[10dvh]"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            onDismiss?.()
          }
        }}
        data-palette
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="w-full max-w-xl overflow-hidden rounded-xl bg-surface shadow-float">{children}</div>
      </div>
    )
  }

  if (variant === 'drawer') {
    return (
      <div
        aria-labelledby={labelledBy}
        aria-modal="true"
        className="fixed inset-0 z-20 flex justify-end bg-scrim"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="flex h-full w-full max-w-2xl flex-col overflow-y-auto bg-surface p-4 shadow-sheet sm:p-6">
          {children}
        </div>
      </div>
    )
  }

  if (variant === 'sheet') {
    return (
      <div
        aria-labelledby={labelledBy}
        aria-modal="true"
        className="fixed inset-0 z-20 bg-scrim"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            onDismiss?.()
          }
        }}
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto bg-surface p-4 shadow-sheet">
          {children}
        </div>
      </div>
    )
  }

  return (
    <div
      aria-labelledby={labelledBy}
      aria-modal="true"
      className="fixed inset-0 z-20 grid place-items-center bg-scrim p-6"
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
    >
      <div className="w-full max-w-md space-y-4 rounded-lg bg-surface p-6 shadow-float">
        {children}
      </div>
    </div>
  )
}

export default FocusTrapDialog
