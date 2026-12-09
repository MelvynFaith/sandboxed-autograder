import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import AuthShell from './AuthShell.jsx'

describe('AuthShell', () => {
  it('shows the photograph only when asked, and keeps it out of the accessibility tree', () => {
    const { container, rerender } = render(
      <AuthShell scene subtitle="Isi form." title="Masuk">
        <p>isi</p>
      </AuthShell>,
    )
    const image = container.querySelector('aside img')
    expect(image).not.toBeNull()
    expect(image.getAttribute('alt')).toBe('')
    expect(image.getAttribute('loading')).toBe('lazy')
    expect(container.querySelector('aside').getAttribute('aria-hidden')).toBe('true')
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Masuk' })).toBeTruthy()

    rerender(
      <AuthShell subtitle="Isi form." title="Daftar">
        <p>isi</p>
      </AuthShell>,
    )
    expect(container.querySelector('aside img')).toBeNull()
  })
})
