import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setUserDisabled } from '../api/admin.js'
import DisableAccountDialog from './DisableAccountDialog.jsx'

vi.mock('../api/admin.js', () => ({ setUserDisabled: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const ani = { id: '7', name: 'Ani', email: 'ani@example.test', role: 'STUDENT', disabled: false }

function open(overrides = {}) {
  const props = { user: ani, onClose: vi.fn(), onDisabled: vi.fn(), ...overrides }
  render(<DisableAccountDialog {...props} />)
  return props
}

describe('DisableAccountDialog', () => {
  it('asks first, with Batal as the safe answer', () => {
    const props = open()

    expect(screen.getByRole('dialog', { name: 'Nonaktifkan akun Ani?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Batal' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))

    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(setUserDisabled).not.toHaveBeenCalled()
  })

  it('disables the account, tells the list about the user and closes', async () => {
    const updated = { ...ani, disabled: true }
    setUserDisabled.mockResolvedValue(updated)
    const props = open()

    fireEvent.click(screen.getByRole('button', { name: 'Nonaktifkan akun' }))

    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1))
    expect(setUserDisabled).toHaveBeenCalledWith('7', true)
    expect(props.onDisabled).toHaveBeenCalledWith(updated)
  })

  it('shows the error and stays open when the server refuses', async () => {
    setUserDisabled.mockRejectedValue(new Error('Administrator aktif terakhir tidak dapat dinonaktifkan.'))
    const props = open()

    fireEvent.click(screen.getByRole('button', { name: 'Nonaktifkan akun' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Administrator aktif terakhir')
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onDisabled).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Nonaktifkan akun' })).toBeEnabled()
  })
})
