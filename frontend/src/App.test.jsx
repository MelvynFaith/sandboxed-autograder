import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.jsx'

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/login')
  vi.stubEnv('VITE_USE_MOCK', 'true')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllEnvs()
})

function submitLogin(email, password) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Kata sandi'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Masuk' }))
}

describe('authentication routes', () => {
  it('logs in and shows the menu for the authenticated role', async () => {
    render(<App />)

    submitLogin('mahasiswa@example.test', 'password123')

    expect(await screen.findByRole('heading', { name: 'Daftar Assignment' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Riwayat' })).toHaveAttribute('href', '/history')
    expect(screen.getByText('mahasiswa')).toBeInTheDocument()
    expect(localStorage.getItem('token')).toBe('mock-access-token-STUDENT')
    expect(localStorage.getItem('refresh_token')).toBe('mock-refresh-token-STUDENT')
    expect(JSON.parse(localStorage.getItem('user')).role).toBe('mahasiswa')
  })

  it('shows a useful error when login fails', async () => {
    render(<App />)

    submitLogin('unknown@example.test', 'wrong-password')

    expect(await screen.findByRole('alert')).toHaveTextContent('Email atau password tidak valid.')
    expect(localStorage.getItem('token')).toBeNull()
  })

  it('registers a student and redirects to login', async () => {
    const { unmount } = render(<App />)
    fireEvent.click(screen.getByRole('link', { name: 'Daftar' }))
    expect(screen.queryByLabelText('Peran')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nama'), { target: { value: 'Siswa Baru' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'baru@example.test' } })
    fireEvent.change(screen.getByLabelText('Kata sandi'), { target: { value: 'secret123' } })
    fireEvent.change(screen.getByLabelText('Ulangi kata sandi'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Daftar' }))

    expect(await screen.findByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(localStorage.getItem('token')).toBeNull()

    unmount()
    window.history.pushState({}, '', '/login')
    render(<App />)
    submitLogin('baru@example.test', 'secret123')
    expect(await screen.findByRole('heading', { name: 'Daftar Assignment' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('user')).nama).toBe('Siswa Baru')
  })

  it('rejects a registration when password confirmation does not match', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('link', { name: 'Daftar' }))
    fireEvent.change(screen.getByLabelText('Nama'), { target: { value: 'Siswa Baru' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'tidak-daftar@example.test' } })
    fireEvent.change(screen.getByLabelText('Kata sandi'), { target: { value: 'secret123' } })
    fireEvent.change(screen.getByLabelText('Ulangi kata sandi'), { target: { value: 'berbeda123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Daftar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pengulangan kata sandi tidak sama.')
    expect(window.location.pathname).toBe('/register')
    expect(localStorage.getItem('token')).toBeNull()
    expect(localStorage.getItem('sandboxed_autograder_mock_users')).toBeNull()
  })

  it('shows a clear message when registration email is already used', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('link', { name: 'Daftar' }))
    fireEvent.change(screen.getByLabelText('Nama'), { target: { value: 'Siswa Baru' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'mahasiswa@example.test' } })
    fireEvent.change(screen.getByLabelText('Kata sandi'), { target: { value: 'secret123' } })
    fireEvent.change(screen.getByLabelText('Ulangi kata sandi'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Daftar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Email sudah terdaftar.')
  })

  it('redirects unauthenticated users to login', async () => {
    window.history.pushState({}, '', '/history')
    render(<App />)

    expect(screen.getByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    submitLogin('mahasiswa@example.test', 'password123')

    // The screen the visitor asked for, not the home of the role.
    await waitFor(() => expect(window.location.pathname).toBe('/history'))
    expect(await screen.findByRole('heading', { name: 'Riwayat Submission' })).toBeInTheDocument()
  })

  it('does not send the next person to the page the previous one left by signing out', async () => {
    render(<App />)
    submitLogin('mahasiswa@example.test', 'password123')
    await screen.findByRole('heading', { name: 'Daftar Assignment' })
    fireEvent.click(screen.getByRole('link', { name: 'Riwayat' }))
    await screen.findByRole('heading', { name: 'Riwayat Submission' })

    fireEvent.click(screen.getByRole('button', { name: 'Keluar' }))
    await screen.findByRole('heading', { name: 'Masuk' })
    submitLogin('mahasiswa@example.test', 'password123')

    expect(await screen.findByRole('heading', { name: 'Daftar Assignment' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/assignments')
  })

  it('does not enable mock login unless the flag is true', () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    render(<App />)

    expect(screen.queryByText(/Mode mock/)).not.toBeInTheDocument()
  })

  it('shows a different menu for lecturer and admin roles', async () => {
    const { unmount } = render(<App />)
    submitLogin('dosen@example.test', 'password123')

    expect(await screen.findByRole('heading', { name: 'Kelola Assignment' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Riwayat' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Profil' })).toHaveAttribute('href', '/profile')
    expect(screen.getByRole('link', { name: 'Kelola Assignment' })).toHaveAttribute(
      'href',
      '/lecturer/assignments',
    )

    unmount()
    localStorage.clear()
    window.history.pushState({}, '', '/login')
    render(<App />)
    submitLogin('admin@example.test', 'password123')

    expect(await screen.findByRole('heading', { name: 'Administrasi' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Riwayat' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Profil' })).toHaveAttribute('href', '/profile')
    expect(screen.getByRole('link', { name: 'Kelola Assignment' })).toHaveAttribute(
      'href',
      '/lecturer/assignments',
    )
    expect(screen.getByRole('link', { name: 'Administrasi' })).toHaveAttribute('href', '/admin')
  })

  it('logs out and protects the current route again', async () => {
    render(<App />)
    submitLogin('mahasiswa@example.test', 'password123')

    await screen.findByRole('heading', { name: 'Daftar Assignment' })
    fireEvent.click(screen.getByRole('button', { name: 'Keluar' }))

    expect(await screen.findByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(localStorage.getItem('token')).toBeNull()
    expect(localStorage.getItem('refresh_token')).toBeNull()
    expect(localStorage.getItem('user')).toBeNull()
  })

  it('updates the current user name on the profile page', async () => {
    const { unmount } = render(<App />)
    submitLogin('mahasiswa@example.test', 'password123')
    await screen.findByRole('heading', { name: 'Daftar Assignment' })
    fireEvent.click(screen.getByRole('link', { name: 'Profil' }))

    const nameInput = await screen.findByLabelText('Nama tampilan')
    expect(within(screen.getByRole('main')).getByText('Mahasiswa Demo')).toBeInTheDocument()
    fireEvent.change(nameInput, { target: { value: 'Nama Baru' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan nama' }))

    expect(await screen.findByText('Nama berhasil diperbarui.')).toBeInTheDocument()
    // The name is on the profile page and, as who is signed in, in the side menu.
    expect(within(screen.getByRole('main')).getByText('Nama Baru')).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('user')).nama).toBe('Nama Baru')

    unmount()
    window.history.pushState({}, '', '/profile')
    render(<App />)
    expect(await screen.findByLabelText('Nama tampilan')).toHaveValue('Nama Baru')
    expect(within(screen.getByRole('main')).getByText('Nama Baru')).toBeInTheDocument()
  })

  it('clears the session after a password change and redirects to login', async () => {
    render(<App />)
    submitLogin('mahasiswa@example.test', 'password123')
    await screen.findByRole('heading', { name: 'Daftar Assignment' })
    fireEvent.click(screen.getByRole('link', { name: 'Profil' }))
    await screen.findByRole('heading', { name: 'Profil' })
    fireEvent.change(screen.getByLabelText('Kata sandi lama'), { target: { value: 'password123' } })
    fireEvent.change(screen.getByLabelText('Kata sandi baru'), { target: { value: 'new-password' } })
    fireEvent.change(screen.getByLabelText('Ulangi kata sandi baru'), { target: { value: 'new-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))

    expect(await screen.findByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Kata sandi sudah diganti. Masuk dengan kata sandi baru.')
    expect(localStorage.getItem('token')).toBeNull()
    expect(localStorage.getItem('refresh_token')).toBeNull()
    expect(localStorage.getItem('user')).toBeNull()

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'mahasiswa@example.test' } })
    fireEvent.change(screen.getByLabelText('Kata sandi'), { target: { value: 'new-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }))
    expect(await screen.findByRole('heading', { name: 'Daftar Assignment' })).toBeInTheDocument()
  })

  it('does not change the password when the repetition differs', async () => {
    render(<App />)
    submitLogin('mahasiswa@example.test', 'password123')
    await screen.findByRole('heading', { name: 'Daftar Assignment' })
    fireEvent.click(screen.getByRole('link', { name: 'Profil' }))
    await screen.findByRole('heading', { name: 'Profil' })
    fireEvent.change(screen.getByLabelText('Kata sandi lama'), { target: { value: 'password123' } })
    fireEvent.change(screen.getByLabelText('Kata sandi baru'), { target: { value: 'new-password' } })
    fireEvent.change(screen.getByLabelText('Ulangi kata sandi baru'), { target: { value: 'new-passw0rd' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pengulangan kata sandi baru tidak sama.')
    expect(localStorage.getItem('token')).not.toBeNull()
  })

  it('shows the three settings sections of the profile', async () => {
    render(<App />)
    submitLogin('mahasiswa@example.test', 'password123')
    await screen.findByRole('heading', { name: 'Daftar Assignment' })
    fireEvent.click(screen.getByRole('link', { name: 'Profil' }))

    for (const name of ['Akun', 'Tampilan', 'Keamanan']) {
      expect(await screen.findByRole('heading', { name, level: 2 })).toBeInTheDocument()
    }
  })

  it('tells a new user to sign in after registering', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('link', { name: 'Daftar' }))
    fireEvent.change(screen.getByLabelText('Nama'), { target: { value: 'Siswa Baru' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'baru@example.test' } })
    fireEvent.change(screen.getByLabelText('Kata sandi'), { target: { value: 'secret123' } })
    fireEvent.change(screen.getByLabelText('Ulangi kata sandi'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Daftar' }))

    expect(await screen.findByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Akun berhasil dibuat. Silakan masuk.')
  })

  it.each(['//evil.example/x', '/\\evil', 'https://evil.example', '/login'])(
    'ignores a return address that leaves the app or is the sign-in page (%s)',
    async (from) => {
      window.history.pushState({ usr: { from }, key: 'k', idx: 0 }, '', '/login')
      render(<App />)
      submitLogin('mahasiswa@example.test', 'password123')

      await screen.findByRole('heading', { name: 'Daftar Assignment' })
      expect(window.location.pathname).toBe('/assignments')
    },
  )

  it('keeps the authenticated profile session when the server rejects a password change', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    localStorage.setItem('token', 'access-token')
    localStorage.setItem('refresh_token', 'refresh-token')
    localStorage.setItem(
      'user',
      JSON.stringify({
        id: 'user-1',
        nama: 'Mahasiswa Demo',
        email: 'mahasiswa@example.test',
        role: 'mahasiswa',
      }),
    )
    window.history.pushState({}, '', '/profile')
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'user-1',
          name: 'Mahasiswa Demo',
          email: 'mahasiswa@example.test',
          role: 'STUDENT',
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({
          error: { code: 'INVALID_PASSWORD', message: 'Kata sandi lama tidak sesuai.' },
        }),
      }))

    render(<App />)
    await screen.findByRole('heading', { name: 'Profil' })
    fireEvent.change(screen.getByLabelText('Kata sandi lama'), { target: { value: 'wrong-password' } })
    fireEvent.change(screen.getByLabelText('Kata sandi baru'), { target: { value: 'new-password' } })
    fireEvent.change(screen.getByLabelText('Ulangi kata sandi baru'), { target: { value: 'new-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ganti kata sandi' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Kata sandi lama tidak sesuai.')
    expect(window.location.pathname).toBe('/profile')
    expect(screen.getByRole('heading', { name: 'Profil' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Profil' })).toBeInTheDocument()
    expect(localStorage.getItem('token')).toBe('access-token')
    expect(localStorage.getItem('refresh_token')).toBe('refresh-token')
    expect(JSON.parse(localStorage.getItem('user'))).toMatchObject({
      id: 'user-1',
      email: 'mahasiswa@example.test',
    })
  })

  it('redirects an unauthenticated profile route to login', () => {
    window.history.pushState({}, '', '/profile')
    render(<App />)

    expect(screen.getByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })
})
