import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadTextFile, importUsersCsv } from '../api/userImport.js'
import { copyText } from './clipboard.js'
import UserImport from './UserImport.jsx'

vi.mock('../api/userImport.js', async (importOriginal) => ({
  ...(await importOriginal()),
  importUsersCsv: vi.fn(),
  downloadTextFile: vi.fn(),
}))
vi.mock('./clipboard.js', () => ({ copyText: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const FILE = 'name,email\nAni,ani@example.test\n'
const answer = {
  created: [
    { name: 'Ani', email: 'ani@example.test', role: 'STUDENT', password: 'K7QM-2XWD-9HPT' },
    { name: 'Dewi', email: 'dewi@example.test', role: 'LECTURER', password: 'AAAA-BBBB-CCCC' },
  ],
  alreadyExists: ['lama@example.test'],
  invalid: [{ line: 5, message: 'Email tidak valid.' }],
}

function csvFile(content = FILE) {
  return new File([content], 'akun.csv', { type: 'text/csv' })
}

async function importFile(onImported = vi.fn().mockResolvedValue()) {
  render(<UserImport onImported={onImported} />)
  fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [csvFile()] } })
  fireEvent.click(screen.getByRole('button', { name: 'Impor akun' }))
  return { onImported, status: await screen.findByRole('status') }
}

describe('UserImport', () => {
  it('sends the file, reloads the list and shows every one-time password once', async () => {
    importUsersCsv.mockResolvedValue(answer)
    render(<UserImport onImported={vi.fn().mockResolvedValue()} />)
    const button = screen.getByRole('button', { name: 'Impor akun' })
    expect(button).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [csvFile()] } })
    expect(button).toBeEnabled()
    fireEvent.click(button)

    const status = await screen.findByRole('status')
    expect(importUsersCsv).toHaveBeenCalledWith(FILE)
    expect(status).toHaveTextContent('2 akun dibuat, 1 sudah ada, 1 baris ditolak.')
    expect(status).toHaveTextContent('hanya ditampilkan sekali')
    const table = within(status).getByRole('table', { name: 'Akun baru dan kata sandi sementaranya' })
    expect(within(table).getByText('K7QM-2XWD-9HPT')).toBeInTheDocument()
    expect(within(table).getByText('Dosen')).toBeInTheDocument()
    expect(within(status).getByText('lama@example.test')).toBeInTheDocument()
    expect(within(status).getByText('Baris 5: Email tidak valid.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Impor akun' })).toBeDisabled()
  })

  it('reloads the list after an import that created accounts, and not after one that did not', async () => {
    importUsersCsv.mockResolvedValueOnce(answer)
    const first = await importFile()
    expect(first.onImported).toHaveBeenCalledTimes(1)
    cleanup()

    importUsersCsv.mockResolvedValueOnce({ created: [], alreadyExists: ['a@x.test'], invalid: [] })
    const second = await importFile()
    expect(second.status).toHaveTextContent('0 akun dibuat, 1 sudah ada.')
    expect(second.onImported).not.toHaveBeenCalled()
  })

  it('downloads the passwords as a CSV file', async () => {
    importUsersCsv.mockResolvedValue(answer)
    await importFile()

    fireEvent.click(screen.getByRole('button', { name: 'Unduh CSV' }))

    expect(downloadTextFile).toHaveBeenCalledTimes(1)
    const [name, text] = downloadTextFile.mock.calls[0]
    expect(name).toBe('akun-baru.csv')
    expect(text).toContain('Ani,ani@example.test,STUDENT,K7QM-2XWD-9HPT')
    expect(text).toContain('Dewi,dewi@example.test,LECTURER,AAAA-BBBB-CCCC')
    expect(await screen.findByText('Berkas sudah diunduh.')).toBeInTheDocument()
  })

  it('copies every address with its password, or says that copying failed', async () => {
    importUsersCsv.mockResolvedValue(answer)
    await importFile()

    copyText.mockResolvedValueOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Salin semua' }))
    expect(await screen.findByText('Tersalin ke clipboard.')).toBeInTheDocument()
    expect(copyText).toHaveBeenCalledWith('ani@example.test\tK7QM-2XWD-9HPT\ndewi@example.test\tAAAA-BBBB-CCCC')

    copyText.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(screen.getByRole('button', { name: 'Salin semua' }))
    expect(await screen.findByText('Gagal menyalin; unduh berkas CSV.')).toBeInTheDocument()
  })

  it('removes the passwords from the screen on request', async () => {
    importUsersCsv.mockResolvedValue(answer)
    await importFile()

    fireEvent.click(screen.getByRole('button', { name: 'Hapus dari layar' }))

    expect(screen.queryByText('K7QM-2XWD-9HPT')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('asks the browser before the page is left while passwords are unsaved', async () => {
    importUsersCsv.mockResolvedValue(answer)
    await importFile()
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }

    expect(leave()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Unduh CSV' }))
    await waitFor(() => expect(leave()).toBe(false))
  })

  it('shows the server message when the import fails, and an oversized file is refused at once', async () => {
    importUsersCsv.mockRejectedValue(new Error('Baris pertama harus memuat kolom name dan email.'))
    render(<UserImport onImported={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [csvFile()] } })
    fireEvent.click(screen.getByRole('button', { name: 'Impor akun' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('kolom name dan email')

    const big = new File(['x'], 'besar.csv', { type: 'text/csv' })
    Object.defineProperty(big, 'size', { value: 2 * 1024 * 1024 })
    fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [big] } })
    expect(screen.getByRole('alert')).toHaveTextContent('Berkas CSV maksimal 1 MiB.')
    expect(screen.getByRole('button', { name: 'Impor akun' })).toBeDisabled()
  })

  it('offers the example file', () => {
    render(<UserImport onImported={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unduh contoh berkas' }))
    expect(downloadTextFile).toHaveBeenCalledWith('contoh-impor-akun.csv', expect.stringContaining('name,email,role'))
  })
})
