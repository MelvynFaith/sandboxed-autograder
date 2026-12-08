import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useMediaQuery, WIDE } from './useMediaQuery.js'

function Probe() {
  return <p>{useMediaQuery(WIDE) ? 'lebar' : 'sempit'}</p>
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete window.matchMedia
})

describe('useMediaQuery', () => {
  it('does not match where the browser has no matchMedia', () => {
    delete window.matchMedia
    render(<Probe />)

    expect(screen.getByText('sempit')).toBeInTheDocument()
  })

  it('follows the query as the window changes and stops listening when it goes away', () => {
    let listener
    const list = {
      matches: false,
      addEventListener: vi.fn((_type, callback) => {
        listener = callback
      }),
      removeEventListener: vi.fn(),
    }
    window.matchMedia = vi.fn(() => list)
    const { unmount } = render(<Probe />)
    expect(screen.getByText('sempit')).toBeInTheDocument()
    expect(window.matchMedia).toHaveBeenCalledWith('(min-width: 1024px)')

    list.matches = true
    act(() => listener())
    expect(screen.getByText('lebar')).toBeInTheDocument()

    unmount()
    expect(list.removeEventListener).toHaveBeenCalled()
  })
})
