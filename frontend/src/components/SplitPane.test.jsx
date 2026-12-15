import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SplitPane from './SplitPane.jsx'

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const renderPane = () => render(<SplitPane end={<p>kanan</p>} label="Lebar soal dan editor" start={<p>kiri</p>} />)
const separator = () => screen.getByRole('separator', { name: 'Lebar soal dan editor' })

describe('SplitPane', () => {
  it('shows both panes and a focusable separator in the middle', () => {
    renderPane()

    expect(screen.getByText('kiri')).toBeInTheDocument()
    expect(screen.getByText('kanan')).toBeInTheDocument()
    expect(separator()).toHaveAttribute('aria-valuenow', '50')
    expect(separator()).toHaveAttribute('aria-valuemin', '30')
    expect(separator()).toHaveAttribute('aria-valuemax', '70')
    expect(separator()).toHaveAttribute('tabindex', '0')
  })

  it('moves by 5 with the arrow keys, jumps with Home and End, and stays within 30 and 70', () => {
    renderPane()

    fireEvent.keyDown(separator(), { key: 'ArrowRight' })
    expect(separator()).toHaveAttribute('aria-valuenow', '55')
    fireEvent.keyDown(separator(), { key: 'ArrowLeft' })
    fireEvent.keyDown(separator(), { key: 'ArrowLeft' })
    expect(separator()).toHaveAttribute('aria-valuenow', '45')
    fireEvent.keyDown(separator(), { key: 'End' })
    expect(separator()).toHaveAttribute('aria-valuenow', '70')
    fireEvent.keyDown(separator(), { key: 'ArrowRight' })
    expect(separator()).toHaveAttribute('aria-valuenow', '70')
    fireEvent.keyDown(separator(), { key: 'Home' })
    fireEvent.keyDown(separator(), { key: 'ArrowLeft' })
    expect(separator()).toHaveAttribute('aria-valuenow', '30')
    fireEvent.keyDown(separator(), { key: 'a' })
    expect(separator()).toHaveAttribute('aria-valuenow', '30')
  })

  it('follows a drag across the container and ignores moves without a pressed button', () => {
    const { container } = renderPane()
    container.firstChild.getBoundingClientRect = () => ({ left: 100, width: 1000 })

    fireEvent.pointerMove(separator(), { clientX: 800, buttons: 1 })
    expect(separator()).toHaveAttribute('aria-valuenow', '70')
    fireEvent.pointerMove(separator(), { clientX: 400, buttons: 1 })
    expect(separator()).toHaveAttribute('aria-valuenow', '30')
    fireEvent.pointerMove(separator(), { clientX: 600, buttons: 1 })
    expect(separator()).toHaveAttribute('aria-valuenow', '50')
    fireEvent.pointerMove(separator(), { clientX: 900, buttons: 0 })
    expect(separator()).toHaveAttribute('aria-valuenow', '50')
    fireEvent.pointerDown(separator(), { pointerId: 1 })
  })

  it('remembers the split, and ignores a stored value outside the limits', () => {
    const { unmount } = renderPane()
    fireEvent.keyDown(separator(), { key: 'ArrowRight' })
    unmount()
    renderPane()
    expect(separator()).toHaveAttribute('aria-valuenow', '55')
    cleanup()

    localStorage.setItem('workspace-split', '5')
    renderPane()
    expect(separator()).toHaveAttribute('aria-valuenow', '50')
  })

  it('still works when the browser storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    renderPane()

    fireEvent.keyDown(separator(), { key: 'ArrowRight' })

    expect(separator()).toHaveAttribute('aria-valuenow', '55')
  })
})
