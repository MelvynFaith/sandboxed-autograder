import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary.jsx'

function Broken({ fail }) {
  if (fail) {
    throw new Error('boom')
  }
  return <p>Halaman baik</p>
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ErrorBoundary', () => {
  it('shows the page when nothing fails', () => {
    render(<ErrorBoundary><Broken fail={false} /></ErrorBoundary>)
    expect(screen.getByText('Halaman baik')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('replaces a page that fails with a message, a reload and a way home', () => {
    render(<ErrorBoundary><Broken fail /></ErrorBoundary>)

    expect(screen.getByRole('alert')).toHaveTextContent('Terjadi galat pada halaman ini')
    expect(screen.getByRole('link', { name: 'Ke beranda' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('button', { name: 'Muat ulang halaman' })).toBeInTheDocument()
    expect(console.error).toHaveBeenCalledWith('Render error:', expect.any(Error), expect.any(String))
  })

  it('reloads the page on request', () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    render(<ErrorBoundary><Broken fail /></ErrorBoundary>)

    fireEvent.click(screen.getByRole('button', { name: 'Muat ulang halaman' }))

    expect(reload).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })

  it('tries again when the path changes, not before', () => {
    const { rerender } = render(<ErrorBoundary resetKey="/a"><Broken fail /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeInTheDocument()

    rerender(<ErrorBoundary resetKey="/a"><Broken fail={false} /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeInTheDocument()

    rerender(<ErrorBoundary resetKey="/b"><Broken fail={false} /></ErrorBoundary>)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('Halaman baik')).toBeInTheDocument()
  })
})
