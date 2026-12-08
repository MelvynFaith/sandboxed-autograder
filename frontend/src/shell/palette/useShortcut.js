import { useEffect } from 'react'

// Ctrl+K, or ⌘K on a Mac. The browsers use it to focus their own search field, so the default is
// cancelled while the page handles it. It does nothing while another dialog is open: two traps of
// focus at once would leave the keyboard with neither.
export function usePaletteShortcut(isOpen, toggle) {
  useEffect(() => {
    function handleKeyDown(event) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') {
        return
      }
      const otherDialogOpen = document.querySelector('[aria-modal="true"]:not([data-palette])')
      if (otherDialogOpen && !isOpen) {
        return
      }
      event.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, toggle])
}

export const shortcutLabel =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '') ? '⌘K' : 'Ctrl K'
