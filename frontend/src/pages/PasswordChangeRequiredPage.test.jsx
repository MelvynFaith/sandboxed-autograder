import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'
import { updatePassword } from '../api/profile.js'

vi.mock('../api/profile.js', () => ({
  getProfile: vi.fn(),
  updateProfileName: vi.fn(),
  updatePassword: vi.fn(),
}))
vi.mock('../api/auth.js', () => ({ login: vi.fn(), logout: vi.fn().mockResolvedValue() }))
vi.mock('../api/assignments.js', () => ({
  getAssignmentsPage: vi.fn().mockResolvedValue({ items: [] }),
  getAssignments: vi.fn().mockResolvedValue([]),
}))

function setUser(extra = {}) {
  localStorage.setItem('token', 'access-token')
  localStorage.setItem('refresh_token', 'refresh-token')
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 'u-1', nama: 'Ani', email: 'ani@example.test', role: 'mahasiswa', ...extra }),
  )
}

function fill(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/assignments')
  updatePassword.mockResolvedValue()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

describe('PasswordChangeRequiredPage', () => {
  it('replaces every page, menus included, while the one-time password is in use', async () => {
    setUser({ mustChangePassword: true })
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Ganti kata sandi' })).toBeInTheDocument()
    expect(screen.getByText(/Halo, Ani/)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument()
    expect(screen.queryByText('Daftar Assignment')).not.toBeInTheDocument()
  })

  it('shows the normal pages for an account without the flag', async () => {
    setUser()
    render(<App />)

    expect(await screen.findByRole('navigation', { name: 'Navigasi utama' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Ganti kata sandi' })).not.toBeInTheDocument()
  })

  it('checks the new password before it asks the server', async () => {
    setUser({ mustChangePassword: true })
    render(<App />)
    await screen.findByRole('heading', { name: 'Ganti kata sandi' })
    const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Simpan kata sandi baru' }))

    fill('Kata sandi sementara', 'K7QM-2XWD-9HPT')
    fill('Kata sandi baru', 'short')
    fill('Ulangi kata sandi baru', 'short')
    // minLength is enforced by the browser on a real submit; jsdom skips it, so call the handler's own check.
    fireEvent.submit(screen.getByRole('button', { name: 'Simpan kata sandi baru' }).closest('form'))
    expect(screen.getByRole('alert')).toHaveTextContent('minimal 8 karakter')

    fill('Kata sandi baru', 'a long enough one')
    fill('Ulangi kata sandi baru', 'a different one')
    submit()
    expect(screen.getByRole('alert')).toHaveTextContent('tidak sama')

    fill('Kata sandi sementara', 'a long enough one')
    fill('Ulangi kata sandi baru', 'a long enough one')
    submit()
    expect(screen.getByRole('alert')).toHaveTextContent('harus berbeda')

    expect(updatePassword).not.toHaveBeenCalled()
  })

  it('changes the password, ends the session and returns to the login page with a notice', async () => {
    setUser({ mustChangePassword: true })
    render(<App />)
    await screen.findByRole('heading', { name: 'Ganti kata sandi' })

    fill('Kata sandi sementara', 'K7QM-2XWD-9HPT')
    fill('Kata sandi baru', 'a long enough one')
    fill('Ulangi kata sandi baru', 'a long enough one')
    fireEvent.click(screen.getByRole('button', { name: 'Simpan kata sandi baru' }))

    await waitFor(() =>
      expect(updatePassword).toHaveBeenCalledWith('K7QM-2XWD-9HPT', 'a long enough one', expect.objectContaining({ id: 'u-1' })),
    )
    expect(await screen.findByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Kata sandi sudah diganti. Masuk dengan kata sandi baru.')
    expect(localStorage.getItem('token')).toBeNull()
  })

  it('shows the server answer when the temporary password is wrong, and keeps the page', async () => {
    updatePassword.mockRejectedValue(new Error('Kata sandi lama tidak sesuai.'))
    setUser({ mustChangePassword: true })
    render(<App />)
    await screen.findByRole('heading', { name: 'Ganti kata sandi' })

    fill('Kata sandi sementara', 'WRONG-WRONG-WRON')
    fill('Kata sandi baru', 'a long enough one')
    fill('Ulangi kata sandi baru', 'a long enough one')
    fireEvent.click(screen.getByRole('button', { name: 'Simpan kata sandi baru' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Kata sandi lama tidak sesuai.')
    expect(screen.getByRole('button', { name: 'Simpan kata sandi baru' })).toBeEnabled()
  })

  it('lets the user sign out instead', async () => {
    setUser({ mustChangePassword: true })
    render(<App />)
    await screen.findByRole('heading', { name: 'Ganti kata sandi' })

    fireEvent.click(screen.getByRole('button', { name: 'Keluar' }))

    expect(await screen.findByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(localStorage.getItem('user')).toBeNull()
  })
})
