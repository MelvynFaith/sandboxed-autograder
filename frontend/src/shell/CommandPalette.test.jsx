import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'

const users = {
  admin: { id: 'u3', nama: 'Admin Demo', email: 'admin@example.test', role: 'admin' },
  mahasiswa: { id: 'u1', nama: 'Mahasiswa Demo', email: 'm@example.test', role: 'mahasiswa' },
  dosen: { id: 'u2', nama: 'Dosen Demo', email: 'd@example.test', role: 'dosen' },
}

function signIn(role, path = '/assignments') {
  localStorage.setItem('token', 'token')
  localStorage.setItem('refresh_token', 'refresh')
  localStorage.setItem('user', JSON.stringify(users[role]))
  window.history.pushState({}, '', path)
}

beforeEach(() => {
  localStorage.clear()
  vi.stubEnv('VITE_USE_MOCK', 'true')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  vi.unstubAllEnvs()
})

async function openWithShortcut(init = { key: 'k', ctrlKey: true }) {
  await screen.findByRole('main')
  fireEvent.keyDown(window, init)
  return screen.findByRole('dialog', { name: 'Cari dan buka' })
}

function box(dialog) {
  return within(dialog).getByRole('combobox')
}

describe('command palette', () => {
  it('opens with Ctrl+K and ⌘K, focuses the field and lists the pages of the role', async () => {
    signIn('mahasiswa')
    render(<App />)
    const dialog = await openWithShortcut()

    expect(box(dialog)).toHaveFocus()
    const pages = within(within(dialog).getByRole('group', { name: 'Halaman' })).getAllByRole('option')
    expect(pages.map((page) => page.textContent)).toEqual(['Daftar Assignment', 'Riwayat', 'Profil'])

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.keyDown(window, { key: 'k', metaKey: true })
    expect(await screen.findByRole('dialog', { name: 'Cari dan buka' })).toBeInTheDocument()
  })

  it('has buttons to open it for people without the keyboard shortcut', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')

    const buttons = screen.getAllByRole('button', { name: /^Cari/ })
    expect(buttons.length).toBeGreaterThan(0)
    fireEvent.click(buttons[0])
    expect(await screen.findByRole('dialog', { name: 'Cari dan buka' })).toBeInTheDocument()
  })

  it('closes with Escape and gives focus back', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')
    const opener = screen.getAllByRole('button', { name: /^Cari/ })[0]
    opener.focus()
    fireEvent.click(opener)
    await screen.findByRole('dialog', { name: 'Cari dan buka' })

    fireEvent.keyDown(window, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(opener).toHaveFocus()
  })

  it('finds an assignment of a student and opens it with Enter', async () => {
    signIn('mahasiswa')
    render(<App />)
    const dialog = await openWithShortcut()

    fireEvent.change(box(dialog), { target: { value: 'struktur' } })

    const option = await within(dialog).findByRole('option', { name: /Struktur Data/ })
    expect(box(dialog)).toHaveAttribute('aria-activedescendant', option.id)
    fireEvent.keyDown(box(dialog), { key: 'Enter' })

    await waitFor(() => expect(window.location.pathname).toBe('/assignments/assignment-2'))
    expect(screen.queryByRole('dialog', { name: 'Cari dan buka' })).not.toBeInTheDocument()
  })

  it('moves the highlight with the arrow keys, around the ends, and opens it on click', async () => {
    signIn('mahasiswa')
    render(<App />)
    const dialog = await openWithShortcut()
    const input = box(dialog)
    const options = () => within(dialog).getAllByRole('option')

    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(options().at(-1)).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(options()[1]).toHaveAttribute('aria-selected', 'true')

    fireEvent.click(within(dialog).getByRole('option', { name: 'Riwayat' }))
    await waitFor(() => expect(window.location.pathname).toBe('/history'))
  })

  it('says so when nothing matches and does not open anything on Enter', async () => {
    signIn('mahasiswa')
    render(<App />)
    const dialog = await openWithShortcut()

    fireEvent.change(box(dialog), { target: { value: 'zzzzqq' } })
    fireEvent.keyDown(box(dialog), { key: 'Enter' })

    expect(within(dialog).getByText(/Tidak ada hasil untuk/)).toBeInTheDocument()
    expect(within(dialog).getByRole('status')).toHaveTextContent('Tidak ada hasil')
    expect(screen.getByRole('dialog', { name: 'Cari dan buka' })).toBeInTheDocument()
  })

  it('offers staff the Courses and the recap of an assignment, and a student neither', async () => {
    signIn('dosen', '/lecturer/assignments')
    render(<App />)
    const dialog = await openWithShortcut()

    fireEvent.change(box(dialog), { target: { value: 'pemrograman' } })
    const course = await within(dialog).findByRole('option', { name: /Pemrograman Dasar/ })
    fireEvent.click(course)
    await waitFor(() => expect(window.location.search).toBe('?courseId=course-1'))
    expect(window.location.pathname).toBe('/courses')

    const again = await openWithShortcut()
    fireEvent.change(box(again), { target: { value: 'rekap algoritma' } })
    fireEvent.click(await within(again).findByRole('option', { name: /Rekap Dasar Algoritma/ }))
    await waitFor(() => expect(window.location.pathname).toBe('/lecturer/assignments/assignment-1/recap'))
  })

  it('keeps Courses and recaps out of a student palette', async () => {
    signIn('mahasiswa')
    render(<App />)
    const dialog = await openWithShortcut()

    fireEvent.change(box(dialog), { target: { value: 'rekap' } })
    expect(within(dialog).queryByRole('group', { name: 'Rekap nilai' })).not.toBeInTheDocument()
    fireEvent.change(box(dialog), { target: { value: 'pemrograman dasar' } })
    expect(within(dialog).queryByRole('group', { name: 'Course' })).not.toBeInTheDocument()
  })

  it('switches the theme and signs out from the palette', async () => {
    signIn('mahasiswa')
    render(<App />)
    const dialog = await openWithShortcut()

    fireEvent.change(box(dialog), { target: { value: 'gelap' } })
    fireEvent.click(await within(dialog).findByRole('option', { name: 'Tampilan: Gelap' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')

    const again = await openWithShortcut()
    fireEvent.change(box(again), { target: { value: 'keluar' } })
    fireEvent.keyDown(box(again), { key: 'Enter' })
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(localStorage.getItem('token')).toBeNull()
  })

  it('offers an administrator the screens of the administration and finds an account', async () => {
    signIn('admin', '/admin/users')
    render(<App />)
    const dialog = await openWithShortcut()

    const pages = within(within(dialog).getByRole('group', { name: 'Halaman' })).getAllByRole('option')
    expect(pages.map((page) => page.textContent)).toEqual(
      expect.arrayContaining(['PenggunaAdministrasi', 'Audit logAdministrasi', 'Antrian dan workerAdministrasi']),
    )

    fireEvent.change(box(dialog), { target: { value: 'dosen' } })
    const account = await within(dialog).findByRole('option', { name: /Dosen Demo/ })
    fireEvent.click(account)

    await waitFor(() => expect(window.location.search).toBe('?q=dosen%40example.test'))
    expect(window.location.pathname).toBe('/admin/users')
    // The user list opens already filtered to that account.
    expect(await screen.findByRole('searchbox', { name: 'Cari pengguna' })).toHaveValue('dosen@example.test')
    expect(await screen.findByText('Dosen Demo', { selector: 'td *, td' })).toBeInTheDocument()
  })

  it('does not ask for accounts for anyone but an administrator, nor for a single letter', async () => {
    signIn('dosen', '/lecturer/assignments')
    render(<App />)
    const dialog = await openWithShortcut()
    fireEvent.change(box(dialog), { target: { value: 'dosen' } })
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(within(dialog).queryByRole('group', { name: 'Pengguna' })).not.toBeInTheDocument()
    cleanup()

    localStorage.clear()
    signIn('admin', '/admin/users')
    render(<App />)
    const adminDialog = await openWithShortcut()
    fireEvent.change(box(adminDialog), { target: { value: 'd' } })
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(within(adminDialog).queryByRole('group', { name: 'Pengguna' })).not.toBeInTheDocument()
  })

  it('leaves another open dialog alone', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')
    fireEvent.click(screen.getByRole('button', { name: 'Buka menu' }))
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })

    expect(screen.queryByRole('dialog', { name: 'Cari dan buka' })).not.toBeInTheDocument()
  })

  it('ignores K with Shift or Alt and the other letters', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')

    fireEvent.keyDown(window, { key: 'K', ctrlKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true, altKey: true })
    fireEvent.keyDown(window, { key: 'j', ctrlKey: true })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('command palette when the lists do not load', () => {
  it('still offers pages and settings and says what is missing', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    signIn('mahasiswa', '/profile')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) =>
        String(url).includes('/profile') || String(url).includes('/users/me')
          ? new Response(JSON.stringify({ id: 'u1', name: 'M', email: 'm@example.test', role: 'STUDENT' }), { status: 200 })
          : new Response(JSON.stringify({ error: { code: 'internal', message: 'x' } }), { status: 500 }),
      ),
    )
    render(<App />)
    await screen.findByRole('main')

    await act(async () => {
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    })
    const dialog = await screen.findByRole('dialog', { name: 'Cari dan buka' })

    expect((await within(dialog).findAllByText(/tidak bisa dimuat/)).length).toBeGreaterThan(0)
    expect(within(dialog).getByRole('option', { name: 'Profil' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
