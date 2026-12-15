import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetUserPassword } from '../api/admin.js'
import { copyText } from './clipboard.js'
import ResetPasswordDialog from './ResetPasswordDialog.jsx'

vi.mock('../api/admin.js', () => ({ resetUserPassword: vi.fn() }))
vi.mock('./clipboard.js', () => ({ copyText: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const ani = { id: '7', name: 'Ani', email: 'ani@example.test', role: 'STUDENT' }
const result = { user: { ...ani, mustChangePassword: true }, password: 'K7QM-2XWD-9HPT' }

function open(overrides = {}) {
  const props = { user: ani, onClose: vi.fn(), onReset: vi.fn(), ...overrides }
  render(<ResetPasswordDialog {...props} />)
  return props
}

describe('ResetPasswordDialog', () => {
  it('asks first, with Batal as the safe answer', () => {
    const props = open()

    expect(screen.getByRole('dialog', { name: 'Reset kata sandi Ani?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Batal' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))

    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(resetUserPassword).not.toHaveBeenCalled()
  })

  it('resets, shows the one-time password once and tells the list about the user', async () => {
    resetUserPassword.mockResolvedValue(result)
    const props = open()

    fireEvent.click(screen.getByRole('button', { name: 'Reset kata sandi' }))

    expect(await screen.findByTestId('one-time-password')).toHaveTextContent('K7QM-2XWD-9HPT')
    expect(resetUserPassword).toHaveBeenCalledWith('7')
    expect(props.onReset).toHaveBeenCalledWith(result.user)
    expect(screen.getByRole('dialog', { name: 'Kata sandi sementara untuk Ani' })).toBeInTheDocument()
    expect(screen.getByText(/hanya ditampilkan sekali/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Selesai' })).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: 'Selesai' }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('copies the password, or says that copying failed', async () => {
    resetUserPassword.mockResolvedValue(result)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Reset kata sandi' }))
    await screen.findByTestId('one-time-password')

    copyText.mockResolvedValueOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Salin' }))
    expect(await screen.findByText('Tersalin ke clipboard.')).toBeInTheDocument()
    expect(copyText).toHaveBeenCalledWith('K7QM-2XWD-9HPT')

    copyText.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(screen.getByRole('button', { name: 'Salin' }))
    expect(await screen.findByText('Gagal menyalin; salin teksnya secara manual.')).toBeInTheDocument()
  })

  it('keeps the question open and shows the server message when the reset fails', async () => {
    resetUserPassword.mockRejectedValue(new Error('Pengguna tidak ditemukan.'))
    const props = open()

    fireEvent.click(screen.getByRole('button', { name: 'Reset kata sandi' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pengguna tidak ditemukan.')
    expect(screen.getByRole('button', { name: 'Reset kata sandi' })).toBeEnabled()
    expect(props.onReset).not.toHaveBeenCalled()
  })

  it('closes on Escape before the reset, and not while it is running', async () => {
    let finish
    resetUserPassword.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const props = open()

    fireEvent.click(screen.getByRole('button', { name: 'Reset kata sandi' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(props.onClose).not.toHaveBeenCalled()

    finish(result)
    await screen.findByTestId('one-time-password')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })
})
