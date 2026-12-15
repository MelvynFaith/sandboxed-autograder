import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'
import { getAssignment } from '../api/assignments.js'
import {
  downloadRecapCsv,
  getAssignmentRecap,
  regradeAssignment,
  regradeSubmission,
} from '../api/gradeRecap.js'
import { getQuestions } from '../api/questions.js'

vi.mock('../api/assignments.js', () => ({ getAssignment: vi.fn() }))
vi.mock('../api/questions.js', () => ({ getQuestions: vi.fn() }))
vi.mock('../api/gradeRecap.js', () => ({
  downloadRecapCsv: vi.fn(),
  getAssignmentRecap: vi.fn(),
  regradeAssignment: vi.fn(),
  regradeSubmission: vi.fn(),
}))

const questions = [
  { id: '8', assignmentId: '4', position: 1, title: 'Jumlah', description: '', languages: ['python'], codeRules: { constructs: [], names: [] } },
  { id: '9', assignmentId: '4', position: 2, title: 'Rata-rata', description: '', languages: ['python'], codeRules: { constructs: [], names: [] } },
]

const recap = {
  assignmentId: '4',
  assignmentTitle: 'Dasar Algoritma',
  questions: [
    { id: '8', position: 1, title: 'Jumlah' },
    { id: '9', position: 2, title: 'Rata-rata' },
  ],
  page: 1,
  pageSize: 50,
  hasNextPage: false,
  items: [
    {
      userId: '1',
      name: 'Ayu Lestari',
      email: 'ayu@example.test',
      submissionCount: 2,
      latestSubmission: {
        id: '11',
        status: 'COMPLETED',
        totalScore: 80,
        maxScore: 100,
        isLate: true,
        staleGrade: false,
        submittedAt: '2026-10-04T03:30:00Z',
      },
      totalScore: 90,
      maxScore: 100,
      questions: [
        {
          questionId: '8',
          bestSubmission: {
            id: '9',
            status: 'COMPLETED',
            totalScore: 90,
            maxScore: 100,
            isLate: false,
            staleGrade: true,
            submittedAt: '2026-10-03T03:30:00Z',
          },
        },
        { questionId: '9', bestSubmission: null },
      ],
    },
    {
      userId: '2',
      name: 'Budi Santoso',
      email: 'budi@example.test',
      submissionCount: 1,
      latestSubmission: {
        id: '12',
        status: 'QUEUED',
        totalScore: null,
        maxScore: null,
        isLate: false,
        staleGrade: false,
        submittedAt: '2026-10-05T02:15:00Z',
      },
      totalScore: null,
      maxScore: null,
      questions: [
        { questionId: '8', bestSubmission: null },
        { questionId: '9', bestSubmission: null },
      ],
    },
    {
      userId: '3',
      name: 'Citra Dewi',
      email: 'citra@example.test',
      submissionCount: 0,
      latestSubmission: null,
      totalScore: null,
      maxScore: null,
      questions: [
        { questionId: '8', bestSubmission: null },
        { questionId: '9', bestSubmission: null },
      ],
    },
  ],
}

function setUser(role = 'dosen') {
  localStorage.setItem('token', 'recap-token')
  localStorage.setItem('refresh_token', 'recap-refresh-token')
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 'user-1', nama: 'Test User', email: 'test@example.test', role }),
  )
}

function rowOf(name) {
  return screen.getByRole('row', { name: new RegExp(name) })
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/lecturer/assignments/4/recap')
  getAssignment.mockResolvedValue({
    id: '4',
    courseId: 'course-1',
    title: 'Dasar Algoritma',
    description: 'Soal',
    deadlineAt: '2026-10-12T16:59:00Z',
    lateUntilAt: '2026-10-13T16:59:00Z',
    questionCount: 2,
  })
  getQuestions.mockResolvedValue(questions)
  getAssignmentRecap.mockResolvedValue(recap)
  downloadRecapCsv.mockResolvedValue('rekap-assignment-4.csv')
  regradeSubmission.mockResolvedValue({ id: '9', status: 'QUEUED' })
  regradeAssignment.mockResolvedValue({ assignmentId: '4', queued: 2, skipped: 1 })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('RecapPage', () => {
  it('names every cell after its column, for the card layout of a phone', async () => {
    setUser()
    render(<App />)
    await screen.findByRole('columnheader', { name: 'Nilai total' })

    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent)
    const cells = within(rowOf('Ayu Lestari')).getAllByRole('cell')
    // The first column is the name (a row header); every other cell carries the name of its column.
    expect(cells.map((cell) => cell.getAttribute('data-label'))).toEqual(headers.slice(1))
  })

  it('explains the columns, including that the number after the slash is the sum of the test case weights', async () => {
    setUser()
    render(<App />)
    await screen.findByRole('columnheader', { name: 'Nilai total' })

    const guide = screen.getByText('Cara membaca tabel ini').closest('details')
    expect(guide).not.toHaveAttribute('open')
    expect(within(guide).getByText('Submission terakhir')).toBeInTheDocument()
    expect(guide).toHaveTextContent('bisa lebih rendah dari nilai terbaiknya')
    expect(guide).toHaveTextContent('Jumlah bobot test case soal itu, bukan batas tetap 100')
  })

  it('shows the total and one cell per question with its best graded submission', async () => {
    setUser()
    render(<App />)

    expect(await screen.findByRole('columnheader', { name: 'Nilai total' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Soal 1: Jumlah' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Soal 2: Rata-rata' })).toBeInTheDocument()

    const ayu = within(rowOf('Ayu Lestari'))
    // The total and the first question's cell both show 90 / 100.
    expect(ayu.getAllByText('90 / 100')).toHaveLength(2)
    // She has a graded answer to one of the two questions, so the total says it covers only that one.
    expect(ayu.getByText('Baru 1 dari 2 soal dinilai')).toBeInTheDocument()
    expect(ayu.getByText('Terlambat')).toBeInTheDocument()
    expect(ayu.getByText('Nilai usang')).toBeInTheDocument()
    expect(ayu.getByText('Belum dinilai')).toBeInTheDocument()
    expect(ayu.getByRole('link', { name: 'Laporan Ayu Lestari' })).toHaveAttribute(
      'href',
      '/submissions/9/report',
    )
    expect(ayu.getByRole('link', { name: 'Kode Ayu Lestari' })).toHaveAttribute(
      'href',
      '/submissions/9/code',
    )

    fireEvent.click(ayu.getByRole('button', { name: 'Nilai ulang Ayu Lestari' }))
    await waitFor(() => expect(regradeSubmission).toHaveBeenCalledWith('9'))
  })

  it('says nothing about coverage once every question has a graded answer', async () => {
    setUser()
    const ayuRow = recap.items[0]
    const graded = ayuRow.questions[0].bestSubmission
    getAssignmentRecap.mockResolvedValue({
      ...recap,
      items: [
        {
          ...ayuRow,
          totalScore: 180,
          maxScore: 200,
          questions: [ayuRow.questions[0], { questionId: '9', bestSubmission: { ...graded, id: '10' } }],
        },
      ],
    })
    render(<App />)

    const ayu = within(await screen.findByRole('row', { name: /Ayu Lestari/ }))
    expect(ayu.getByText('180 / 200')).toBeInTheDocument()
    expect(ayu.queryByText(/soal dinilai/)).not.toBeInTheDocument()
  })

  it('shows no grades for a practice assignment', async () => {
    setUser()
    const practiceRow = recap.items[0]
    getAssignmentRecap.mockResolvedValue({
      ...recap,
      kind: 'PRACTICE',
      items: [
        {
          ...practiceRow,
          totalScore: null,
          maxScore: null,
          latestSubmission: { ...practiceRow.latestSubmission, totalScore: null, maxScore: null },
          questions: practiceRow.questions.map((cell) => ({ ...cell, bestSubmission: null })),
        },
      ],
    })
    render(<App />)

    expect(await screen.findByRole('columnheader', { name: 'Nilai total' })).toBeInTheDocument()
    const ayu = within(rowOf('Ayu Lestari'))
    // The total and both question cells say so, and no score or "Belum dinilai" appears.
    expect(ayu.getAllByText('Tidak dinilai')).toHaveLength(3)
    expect(ayu.queryByText('Belum dinilai')).not.toBeInTheDocument()
    expect(ayu.queryByText(/\/ 100/)).not.toBeInTheDocument()
    expect(screen.getByText(/Assignment ini tidak dinilai/)).toBeInTheDocument()
    // The guide keeps only what applies without scores.
    expect(screen.getByText('Cara membaca tabel ini').closest('details')).not.toHaveTextContent('Jumlah bobot')
  })

  it('sums up the page and explains stale grades', async () => {
    setUser()
    render(<App />)

    expect(
      await screen.findByText('2 dari 3 mahasiswa sudah mengumpulkan. 1 mahasiswa punya nilai usang.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/Test case berubah sesudah beberapa submission dinilai/)).toBeInTheDocument()
    expect(within(rowOf('Ayu Lestari')).getAllByTestId('score-meter')).toHaveLength(2)
    expect(within(rowOf('Budi Santoso')).queryByTestId('score-meter')).not.toBeInTheDocument()
  })

  it('leaves out the stale note when every grade is current', async () => {
    getAssignmentRecap.mockResolvedValue({
      ...recap,
      hasNextPage: true,
      items: recap.items.map((row) => ({
        ...row,
        questions: row.questions.map((cell) => (
          cell.bestSubmission
            ? { ...cell, bestSubmission: { ...cell.bestSubmission, staleGrade: false } }
            : cell
        )),
      })),
    })
    setUser()
    render(<App />)

    expect(
      await screen.findByText('Halaman 1: 2 dari 3 mahasiswa sudah mengumpulkan.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Test case berubah/)).not.toBeInTheDocument()
  })

  it('lists every enrolled student with the total, the question cells and links', async () => {
    setUser()
    render(<App />)

    expect(await screen.findByText('Ayu Lestari')).toBeInTheDocument()
    expect(getAssignmentRecap).toHaveBeenCalledWith('4', { page: 1, pageSize: 50 })
    expect(screen.getByRole('heading', { level: 1, name: 'Dasar Algoritma' })).toBeInTheDocument()

    const ayu = within(rowOf('Ayu Lestari'))
    // The newest submission shows its score, not the word "Selesai".
    expect(ayu.getByText('80 / 100')).toBeInTheDocument()
    expect(ayu.queryByText('Selesai')).not.toBeInTheDocument()
    expect(ayu.getByRole('link', { name: 'Laporan Ayu Lestari' })).toHaveAttribute(
      'href',
      '/submissions/9/report',
    )

    const queued = within(rowOf('Budi Santoso'))
    expect(queued.getByText('Antre')).toBeInTheDocument()
    expect(queued.getAllByText('Belum dinilai')).toHaveLength(3)
    expect(queued.queryByText('Terlambat')).not.toBeInTheDocument()
    expect(queued.queryByRole('button', { name: /Nilai ulang/ })).not.toBeInTheDocument()

    const none = within(rowOf('Citra Dewi'))
    expect(none.getByText('Belum mengumpulkan')).toBeInTheDocument()
    expect(none.getAllByText('Belum dinilai')).toHaveLength(3)
  })

  it('downloads the CSV through the API client and reports the file name', async () => {
    setUser('admin')
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Unduh CSV' }))

    expect(await screen.findByRole('status')).toHaveTextContent('rekap-assignment-4.csv')
    expect(downloadRecapCsv).toHaveBeenCalledWith('4')
  })

  it('shows an error when the CSV download fails', async () => {
    setUser()
    downloadRecapCsv.mockRejectedValue(new Error('Gagal mengunduh rekap nilai (500).'))
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Unduh CSV' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Gagal mengunduh rekap nilai')
  })

  it('regrades one question submission and reloads the recap', async () => {
    setUser()
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Nilai ulang Ayu Lestari' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Submission Ayu Lestari dijadwalkan untuk dinilai ulang.',
    )
    expect(regradeSubmission).toHaveBeenCalledWith('9')
    await waitFor(() => expect(getAssignmentRecap).toHaveBeenCalledTimes(2))
  })

  it('polls the recap until a regraded question submission finishes', async () => {
    setUser()
    const withFirstCell = (bestSubmission) => ({
      ...recap,
      items: recap.items.map((row) => (row.userId === '1'
        ? { ...row, questions: [{ questionId: '8', bestSubmission }, row.questions[1]] }
        : row)),
    })
    const best = recap.items[0].questions[0].bestSubmission
    getAssignmentRecap
      .mockResolvedValueOnce(recap)
      .mockResolvedValueOnce(withFirstCell({ ...best, status: 'QUEUED', totalScore: null, maxScore: null }))
      .mockResolvedValueOnce(withFirstCell({ ...best, status: 'COMPLETED', totalScore: 100, maxScore: 100, staleGrade: false }))
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Nilai ulang Ayu Lestari' }))
    await screen.findByRole('status')
    await waitFor(() => expect(getAssignmentRecap).toHaveBeenCalledTimes(2))
    await waitFor(
      () => expect(getAssignmentRecap).toHaveBeenCalledTimes(3),
      { interval: 50, timeout: 5000 },
    )

    expect(within(rowOf('Ayu Lestari')).getAllByText('100 / 100').length).toBeGreaterThan(0)
  })

  it('shows the server message when a single regrade is refused', async () => {
    setUser()
    regradeSubmission.mockRejectedValue(new Error('Berkas kode sudah dihapus karena masa retensi.'))
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Nilai ulang Ayu Lestari' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('masa retensi')
  })

  it('asks in the page before regrading the whole assignment', async () => {
    setUser()
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Nilai ulang semua' }))
    const confirmation = screen.getByRole('dialog', {
      name: 'Konfirmasi penilaian ulang seluruh assignment',
    })
    const confirmButton = within(confirmation).getByRole('button', { name: 'Ya, nilai ulang semua' })
    const cancelButton = within(confirmation).getByRole('button', { name: 'Batal' })
    expect(cancelButton).toHaveFocus()
    expect(regradeAssignment).not.toHaveBeenCalled()

    fireEvent.keyDown(window, { key: 'Tab' })
    expect(confirmButton).toHaveFocus()
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(cancelButton).toHaveFocus()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(regradeAssignment).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nilai ulang semua' })).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Nilai ulang semua' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ya, nilai ulang semua' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      '2 submission dijadwalkan untuk dinilai ulang, 1 dilewati.',
    )
    expect(regradeAssignment).toHaveBeenCalledWith('4')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows an explicit error when the recap cannot be loaded', async () => {
    setUser()
    getAssignmentRecap.mockRejectedValue(new Error('Assignment tidak ditemukan.'))
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Gagal memuat rekap nilai: Assignment tidak ditemukan.',
    )
    expect(screen.queryByRole('button', { name: 'Unduh CSV' })).not.toBeInTheDocument()
  })

  it('paginates the recap', async () => {
    setUser()
    getAssignmentRecap.mockImplementation(async (_id, { page }) =>
      page === 1
        ? { ...recap, hasNextPage: true }
        : { ...recap, page: 2, items: [recap.items[2]], hasNextPage: false },
    )
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Berikutnya' }))

    expect(await screen.findByText('Halaman 2')).toBeInTheDocument()
    expect(getAssignmentRecap).toHaveBeenLastCalledWith('4', { page: 2, pageSize: 50 })
    expect(screen.getByRole('button', { name: 'Berikutnya' })).toBeDisabled()
  })

  describe('narrowing the rows', () => {
    const names = () =>
      screen.getAllByRole('rowheader').map((header) => header.querySelector('.font-medium').textContent)

    it('counts the rows for each filter and keeps the page total', async () => {
      setUser()
      render(<App />)
      await screen.findByText('Ayu Lestari')

      const filters = within(screen.getByRole('group', { name: 'Filter mahasiswa' }))
      expect(filters.getByRole('button', { name: 'Semua 3' })).toHaveAttribute('aria-pressed', 'true')
      expect(filters.getByRole('button', { name: 'Belum mengumpulkan 1' })).toBeInTheDocument()
      expect(filters.getByRole('button', { name: 'Nilai usang 1' })).toBeInTheDocument()
      expect(filters.getByRole('button', { name: 'Terlambat 1' })).toBeInTheDocument()
    })

    it.each([
      ['Belum mengumpulkan 1', ['Citra Dewi']],
      ['Nilai usang 1', ['Ayu Lestari']],
      ['Terlambat 1', ['Ayu Lestari']],
    ])('shows only the %s rows', async (label, expected) => {
      setUser()
      render(<App />)
      await screen.findByText('Ayu Lestari')

      fireEvent.click(screen.getByRole('button', { name: label }))

      expect(names()).toEqual(expected)
      expect(screen.getByText('Menampilkan 1 dari 3 mahasiswa.')).toBeInTheDocument()
    })

    it('searches name and email, and clears both filters from the empty state', async () => {
      setUser()
      render(<App />)
      await screen.findByText('Ayu Lestari')

      fireEvent.change(screen.getByLabelText('Cari mahasiswa'), { target: { value: 'BUDI@' } })
      expect(names()).toEqual(['Budi Santoso'])

      fireEvent.click(screen.getByRole('button', { name: 'Nilai usang 1' }))
      expect(screen.getByText('Tidak ada mahasiswa yang cocok')).toBeInTheDocument()
      expect(screen.queryByRole('table')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Hapus filter' }))
      expect(names()).toHaveLength(3)
      expect(screen.getByLabelText('Cari mahasiswa')).toHaveValue('')
    })

    it('says the filters only cover the loaded page when there is another page', async () => {
      setUser()
      getAssignmentRecap.mockResolvedValue({ ...recap, hasNextPage: true })
      render(<App />)
      await screen.findByText('Ayu Lestari')

      fireEvent.click(screen.getByRole('button', { name: 'Terlambat 1' }))

      expect(screen.getByText('Menampilkan 1 dari 3 mahasiswa di halaman ini.')).toBeInTheDocument()
    })
  })

  it('shows the status of a newest submission that is not graded yet instead of a score', async () => {
    setUser()
    render(<App />)
    await screen.findByText('Budi Santoso')

    const row = within(rowOf('Budi Santoso'))
    expect(row.getByText('Antre')).toBeInTheDocument()
    expect(row.queryByText(/\/ 100/)).not.toBeInTheDocument()
  })

  it('shows an empty state when nobody is enrolled', async () => {
    setUser()
    getAssignmentRecap.mockResolvedValue({ ...recap, items: [] })
    render(<App />)

    expect(await screen.findByText('Belum ada mahasiswa yang terdaftar')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Filter mahasiswa' })).not.toBeInTheDocument()
  })

  it('redirects students away from the recap', async () => {
    setUser('mahasiswa')
    render(<App />)

    expect(await screen.findByRole('navigation', { name: 'Navigasi utama' })).toBeInTheDocument()
    expect(getAssignmentRecap).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/assignments')
  })
})
