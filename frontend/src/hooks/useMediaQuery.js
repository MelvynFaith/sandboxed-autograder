import { useSyncExternalStore } from 'react'

// The width from which the assignment workspace puts the problem and the editor side by side (the
// `lg` breakpoint of the layout).
export const WIDE = '(min-width: 1024px)'

// Whether a CSS media query matches now, kept up to date as the window changes. Where the browser
// has no matchMedia (the tests remove it, src/test/setup.js) it does not match, so the narrow layout is the default.
export function useMediaQuery(query) {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window.matchMedia !== 'function') {
        return () => {}
      }
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false,
  )
}
