import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'
import { markMockSubmissionGraded } from '../api/submissionHistory.js'

vi.mock('../api/submissionStatus.js', () => ({
  subscribeToSubmissionStatus: vi.fn((_submissionId, { onStatus }) => {
    onStatus({ status: 'QUEUED', current_test: 0, total_tests: 0 })
    return vi.fn()
  }),
}))

function setUser(role) {
  localStorage.setItem('token', 'test-token')
  localStorage.setItem('refresh_token', 'test-refresh-token')
  localStorage.setItem(
    'user',
    JSON.stringify({
      id: role === 'mahasiswa' ? 'mock-student' : 'user-1',
      nama: 'Test User',
      email: 'test@example.test',
      role,
    }),
  )
}

function paginated(items, page = 1, pageSize = 10, hasNext = false) {
  return { items, page, page_size: pageSize, has_next: hasNext }
}

function jsonResponse(status, payload) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload }
}

beforeAll(async () => {
  await Promise.all([
    import('./assignment/AssignmentLayout.jsx'),
    import('./assignment/ProblemTab.jsx'),
    import('../components/AssignmentDescription.jsx'),
  ])
})

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/assignments')
  vi.stubEnv('VITE_USE_MOCK', 'true')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-13T12:00:00+07:00'))
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const tableOf = () => screen.findByRole('table', { name: 'Assignment pada Pemrograman Dasar' })

describe('student assignment list', () => {
  it('lists each course as a table of assignments with deadlines, the latest submission and the grade', async () => {
    setUser('mahasiswa')
    render(<App />)

    const table = await tableOf()
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Assignment',
      'Deadline (WIB)',
      'Batas terlambat (WIB)',
      'Submission terakhir',
      'Nilai',
    ])
    // Every assignment of the course: the two above and the two JavaScript and TypeScript ones.
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(4)

    const first = within(rows[0])
    expect(first.getByRole('link', { name: 'Dasar Algoritma' })).toHaveAttribute(
      'href',
      '/assignments/assignment-1',
    )
    // A single-question assignment shows no count; a multi-question one names its questions.
    expect(first.queryByText(/soal/)).not.toBeInTheDocument()
    expect(within(rows[1]).getByText('2 soal')).toBeInTheDocument()
    expect(first.getByText('12 Okt 2026, 23.59')).toBeInTheDocument()
    expect(first.getByText('Masa terlambat')).toBeInTheDocument()
    expect(await first.findByText('Selesai')).toBeInTheDocument()
    expect(first.getByText('85 / 100')).toBeInTheDocument()

    // Submitted but not graded yet, and nothing submitted: no grade in either.
    const second = within(rows[1])
    expect(second.queryByText('Masa terlambat')).not.toBeInTheDocument()
    expect(await second.findByText('Antre')).toBeInTheDocument()
    expect(await second.findByText('Belum ada nilai')).toBeInTheDocument()
    expect(await within(rows[2]).findByText('Belum ada nilai')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Belum mengumpulkan')).toBeInTheDocument()
  })

  it('adds up the best grade of each question and says how many questions are graded', async () => {
    markMockSubmissionGraded('submission-3')
    setUser('mahasiswa')
    render(<App />)

    const rows = within(await tableOf()).getAllByRole('row').slice(1)
    expect(await within(rows[1]).findByText('3 / 3')).toBeInTheDocument()
    expect(within(rows[1]).getByText('1 dari 2 soal')).toBeInTheDocument()
  })

  it('puts what needs doing first, soonest deadline first, and leaves out closed assignments', async () => {
    setUser('mahasiswa')
    render(<App />)

    const panel = await screen.findByRole('region', { name: 'Perlu dikerjakan' })
    await waitFor(() => expect(within(panel).getAllByRole('listitem').length).toBeGreaterThan(0))
    expect(within(panel).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Dasar Algoritma',
      'Struktur Data',
      'Hitung Kata (JavaScript)',
      'Hitung Kata (TypeScript)',
    ])
    expect(within(panel).getByText('Masa terlambat')).toBeInTheDocument()
  })

  it('says everything is done when no open assignment is left to do', async () => {
    setUser('mahasiswa')
    vi.setSystemTime(new Date('2026-10-13T12:00:00+07:00'))
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const submission = {
      id: 9,
      assignment_id: 4,
      assignment_title: 'Tugas Algoritma',
      status: 'COMPLETED',
      total_score: 10,
      max_score: 10,
      is_late: false,
      submitted_at: '2026-10-12T01:00:00Z',
      question_position: 1,
    }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, paginated([{ id: 1, code: 'CS101', name: 'Algoritma', term: '2026' }])))
      .mockResolvedValueOnce(jsonResponse(200, paginated([
        {
          id: 4,
          course_id: 1,
          title: 'Tugas Algoritma',
          description: 'Deskripsi',
          deadline_at: '2026-10-20T16:59:00Z',
          late_until_at: '2026-10-21T16:59:00Z',
          question_count: 1,
        },
      ])))
      .mockResolvedValueOnce(jsonResponse(200, paginated([submission])))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    expect(await screen.findByText('Semua assignment yang masih dibuka sudah selesai.')).toBeInTheDocument()
    expect(screen.getByText('10 / 10')).toBeInTheDocument()
  })

  it('narrows the list by the state of the submission window', async () => {
    setUser('mahasiswa')
    render(<App />)
    await tableOf()
    const filter = screen.getByRole('group', { name: 'Filter assignment' })
    expect(within(filter).getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(filter).getByRole('button', { name: 'Masa terlambat' }))
    expect(within(filter).getByRole('button', { name: 'Masa terlambat' })).toHaveAttribute('aria-pressed', 'true')
    const rows = within(await tableOf()).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByRole('link', { name: 'Dasar Algoritma' })).toBeInTheDocument()

    fireEvent.click(within(filter).getByRole('button', { name: 'Ditutup' }))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByText('Tidak ada assignment yang cocok dengan filter ini.')).toBeInTheDocument()

    fireEvent.click(within(filter).getByRole('button', { name: 'Aktif' }))
    expect(within(await tableOf()).getAllByRole('row').slice(1)).toHaveLength(3)
  })

  it('keeps the statement, the upload and the submissions off the list', async () => {
    setUser('mahasiswa')
    render(<App />)

    await tableOf()
    expect(screen.queryByText(/Buat program Python/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Kode Python/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Upload|Kirim/ })).not.toBeInTheDocument()
  })

  it('opens the problem page from the list', async () => {
    setUser('mahasiswa')
    render(<App />)

    fireEvent.click(within(await tableOf()).getByRole('link', { name: 'Dasar Algoritma' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Dasar Algoritma' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/assignments/assignment-1')
  })

  it('sends lecturers and administrators to their own home instead', async () => {
    setUser('dosen')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Kelola Assignment' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/lecturer/assignments')
    expect(screen.queryByRole('region', { name: 'Perlu dikerjakan' })).not.toBeInTheDocument()
    cleanup()

    localStorage.clear()
    window.history.pushState({}, '', '/assignments')
    setUser('admin')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Administrasi' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin/users')
  })
})
