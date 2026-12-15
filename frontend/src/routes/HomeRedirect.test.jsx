import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'
import { homeFor } from './roles.js'

function signIn(role) {
  localStorage.setItem('token', 'token')
  localStorage.setItem('refresh_token', 'refresh')
  localStorage.setItem('user', JSON.stringify({ id: 'u1', nama: 'Pengguna', email: 'p@example.test', role }))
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

describe('homeFor', () => {
  it('names the screen each role starts from', () => {
    expect(homeFor('mahasiswa')).toBe('/assignments')
    expect(homeFor('dosen')).toBe('/lecturer/assignments')
    expect(homeFor('admin')).toBe('/admin/users')
    expect(homeFor('unknown')).toBe('/assignments')
  })
})

describe('the address /', () => {
  it.each([
    ['mahasiswa', 'Daftar Assignment', '/assignments'],
    ['dosen', 'Kelola Assignment', '/lecturer/assignments'],
    ['admin', 'Administrasi', '/admin/users'],
  ])('opens the home of a %s', async (role, heading, path) => {
    signIn(role)
    window.history.pushState({}, '', '/')
    render(<App />)

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
    expect(window.location.pathname).toBe(path)
  })
})
