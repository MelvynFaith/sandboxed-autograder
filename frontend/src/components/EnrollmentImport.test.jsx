import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { importEnrollmentsCsv } from '../api/courses.js'
import EnrollmentImport from './EnrollmentImport.jsx'

vi.mock('../api/courses.js', () => ({ importEnrollmentsCsv: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function csvFile(content, name = 'kelas.csv') {
  return new File([content], name, { type: 'text/csv' })
}

function renderImport(overrides = {}) {
  const props = { courseId: '3', onImported: vi.fn().mockResolvedValue(), setError: vi.fn(), ...overrides }
  render(<EnrollmentImport {...props} />)
  fireEvent.click(screen.getByText('Impor mahasiswa dari CSV'))
  return props
}

describe('EnrollmentImport', () => {
  it('sends the file, refreshes the list and names every address that needs attention', async () => {
    importEnrollmentsCsv.mockResolvedValue({
      enrolled: 2,
      alreadyEnrolled: 1,
      notFound: ['baru@example.test'],
      notStudent: ['dosen@example.test'],
      invalid: [{ line: 7, value: 'bukan-email' }, { line: 9, value: '' }],
    })
    const props = renderImport()
    const button = screen.getByRole('button', { name: 'Impor CSV' })
    expect(button).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Berkas CSV'), {
      target: { files: [csvFile('name,email\nAni,ani@example.test\n')] },
    })
    expect(button).toBeEnabled()
    fireEvent.click(button)

    const status = await screen.findByRole('status')
    expect(importEnrollmentsCsv).toHaveBeenCalledWith('3', 'name,email\nAni,ani@example.test\n')
    expect(status).toHaveTextContent('2 mahasiswa didaftarkan, 1 sudah terdaftar, 4 baris perlu diperiksa.')
    expect(within(status).getByText('baru@example.test')).toBeInTheDocument()
    expect(within(status).getByText('dosen@example.test')).toBeInTheDocument()
    expect(within(status).getByText('Baris 7: bukan-email')).toBeInTheDocument()
    expect(within(status).getByText('Baris 9: (kosong)')).toBeInTheDocument()
    expect(props.onImported).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Impor CSV' })).toBeDisabled()
  })

  it('shows a plain summary when nothing needs attention', async () => {
    importEnrollmentsCsv.mockResolvedValue({
      enrolled: 3,
      alreadyEnrolled: 0,
      notFound: [],
      notStudent: [],
      invalid: [],
    })
    renderImport()
    fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [csvFile('email\na@example.test\n')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Impor CSV' }))

    expect(await screen.findByRole('status')).toHaveTextContent('3 mahasiswa didaftarkan, 0 sudah terdaftar.')
    expect(screen.queryByText(/Belum punya akun/)).not.toBeInTheDocument()
  })

  it('reports an API error and keeps the file for another try', async () => {
    importEnrollmentsCsv.mockRejectedValue(new Error('Baris pertama harus memuat kolom email.'))
    const props = renderImport()
    fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [csvFile('nim\n1\n')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Impor CSV' }))

    await waitFor(() => expect(props.setError).toHaveBeenLastCalledWith('Baris pertama harus memuat kolom email.'))
    expect(props.onImported).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Impor CSV' })).toBeEnabled()
  })

  it('refuses a file over 1 MiB before sending it', () => {
    const props = renderImport()
    const large = csvFile('x')
    Object.defineProperty(large, 'size', { value: 1024 * 1024 + 1 })
    fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [large] } })

    expect(props.setError).toHaveBeenLastCalledWith('Berkas CSV maksimal 1 MiB.')
    expect(screen.getByRole('button', { name: 'Impor CSV' })).toBeDisabled()
    expect(importEnrollmentsCsv).not.toHaveBeenCalled()
  })
})
