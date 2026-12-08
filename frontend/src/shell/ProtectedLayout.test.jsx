import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'

const users = {
  mahasiswa: { id: 'u1', nama: 'Mahasiswa Demo', email: 'm@example.test', role: 'mahasiswa' },
  dosen: { id: 'u2', nama: 'Dosen Demo', email: 'd@example.test', role: 'dosen' },
  admin: { id: 'u3', nama: 'Admin Demo', email: 'a@example.test', role: 'admin' },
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
  vi.unstubAllEnvs()
})

function sideMenu() {
  return screen.getByRole('navigation', { name: 'Navigasi utama' })
}

describe('signed-in shell', () => {
  it.each([
    ['mahasiswa', ['Daftar Assignment', 'Riwayat', 'Profil']],
    ['dosen', ['Daftar Assignment', 'Course', 'Kelola Assignment', 'Profil']],
    ['admin', ['Course', 'Kelola Assignment', 'Administrasi', 'Profil']],
  ])('offers a %s exactly their own sections', async (role, labels) => {
    signIn(role)
    render(<App />)
    await screen.findByRole('main')

    const links = within(sideMenu()).getAllByRole('link').map((link) => link.textContent)
    expect(links).toEqual(labels)
  })

  it('marks the open section as the current page', async () => {
    signIn('mahasiswa', '/history')
    render(<App />)
    await screen.findByRole('main')

    expect(within(sideMenu()).getByRole('link', { name: 'Riwayat' })).toHaveAttribute('aria-current', 'page')
    expect(within(sideMenu()).getByRole('link', { name: 'Daftar Assignment' })).not.toHaveAttribute('aria-current')
  })

  it('shows who is signed in and signs out', async () => {
    signIn('dosen')
    render(<App />)
    await screen.findByRole('main')

    expect(screen.getByText('Dosen Demo')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }))

    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(localStorage.getItem('token')).toBeNull()
  })

  it('has a skip link to the page content', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')

    const skip = screen.getByRole('link', { name: 'Lewati ke isi halaman' })
    expect(skip).toHaveAttribute('href', '#isi')
    expect(document.getElementById('isi')).toContainElement(screen.getByRole('main'))
  })

  it('keeps a role off the pages of another', async () => {
    signIn('mahasiswa', '/lecturer/assignments')
    render(<App />)

    await waitFor(() => expect(window.location.pathname).toBe('/assignments'))
    expect(await screen.findByRole('heading', { name: 'Daftar Assignment' })).toBeInTheDocument()
  })

  it('sends a signed-out visitor to the login page', async () => {
    window.history.pushState({}, '', '/assignments')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
  })
})

describe('sheet menu of a narrow screen', () => {
  it('opens as a dialog, holds the same links, and closes with Escape and focus returns', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const opener = screen.getByRole('button', { name: 'Buka menu' })
    fireEvent.click(opener)

    const dialog = screen.getByRole('dialog', { name: 'Menu' })
    expect(opener).toHaveAttribute('aria-expanded', 'true')
    const phoneNav = within(dialog).getByRole('navigation', { name: 'Navigasi ponsel' })
    expect(within(phoneNav).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Daftar Assignment',
      'Riwayat',
      'Profil',
    ])
    expect(dialog).toContainElement(document.activeElement)

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('closes when a link is followed and when the scrim is clicked', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')

    fireEvent.click(screen.getByRole('button', { name: 'Buka menu' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Riwayat' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Riwayat Submission' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Buka menu' }))
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes with its own button and signs out from inside', async () => {
    signIn('mahasiswa')
    render(<App />)
    await screen.findByRole('main')

    fireEvent.click(screen.getByRole('button', { name: 'Buka menu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tutup menu' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Buka menu' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Logout' }))
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
  })
})
