import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App.jsx'
import { getAssignment } from '../../api/assignments.js'
import { getQuestions } from '../../api/questions.js'
import { getTestCases, updateTestCase } from '../../api/testcases.js'

vi.mock('../../api/assignments.js', () => ({ getAssignment: vi.fn() }))
vi.mock('../../api/questions.js', () => ({ getQuestions: vi.fn() }))
vi.mock('../../api/testcases.js', () => ({
  createTestCase: vi.fn(),
  deleteTestCase: vi.fn(),
  getTestCases: vi.fn(),
  updateTestCase: vi.fn(),
}))

const testCase = (id, weight, hidden) => ({
  id,
  externalId: `tc_0${id}`,
  input: `${id}\n`,
  expectedOutput: `${id * 2}\n`,
  weight,
  hidden,
  matchMode: 'WHITESPACE_INSENSITIVE',
})

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 'token')
  localStorage.setItem('refresh_token', 'refresh')
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 'u1', nama: 'Dosen', email: 'dosen@example.test', role: 'dosen' }),
  )
  getAssignment.mockResolvedValue({
    id: '7',
    courseId: '3',
    title: 'Deret Fibonacci',
    description: 'Hitung deret.',
    deadlineAt: '2026-10-12T16:59:00.000Z',
    lateUntilAt: '2026-10-13T16:59:00.000Z',
  })
  getQuestions.mockResolvedValue([{
    id: '21',
    assignmentId: '7',
    position: 1,
    title: 'Deret Fibonacci',
    description: 'Hitung deret.',
    languages: ['python'],
    codeRules: { constructs: [], names: [] },
  }])
  window.history.pushState({}, '', '/lecturer/assignments/7/testcases?courseId=3')
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('test case tab', () => {
  it('lists the test cases in a table with the total weight', async () => {
    getTestCases.mockResolvedValue([testCase(1, 20, false), testCase(2, 30, true), testCase(3, 50, true)])
    render(<App />)

    const table = await screen.findByRole('table', { name: 'Test case soal ini' })
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(5)
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('tc_01')
    expect(within(rows[1]).getByText('Terlihat')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Tersembunyi')).toBeInTheDocument()
    expect(within(rows[4]).getByRole('rowheader', { name: 'Total bobot' })).toBeInTheDocument()
    expect(rows[4]).toHaveTextContent('100')
    expect(screen.getByText('3 test case, 2 tersembunyi. Nilai maksimum 100.')).toBeInTheDocument()
  })

  it('previews the input and the output, and names the matching mode in words', async () => {
    getTestCases.mockResolvedValue([
      { ...testCase(1, 10, false), input: '3\n4\n5\n', expectedOutput: '12\n', matchMode: 'EXACT' },
      { ...testCase(2, 10, false), input: '', expectedOutput: 'x'.repeat(80) },
    ])
    render(<App />)

    const rows = within(await screen.findByRole('table', { name: 'Test case soal ini' })).getAllByRole('row')
    expect(within(rows[1]).getByText('3…')).toHaveAttribute('title', '3\n4\n5\n')
    expect(within(rows[1]).getByText('12')).toBeInTheDocument()
    const exact = within(rows[1]).getByText('Persis')
    expect(exact).toHaveAttribute('title', 'EXACT')
    expect(within(rows[2]).getByText('kosong')).toBeInTheDocument()
    expect(within(rows[2]).getByText(`${'x'.repeat(60)}…`)).toBeInTheDocument()
    expect(within(rows[2]).getByText('Abaikan spasi')).toBeInTheDocument()
  })

  it('warns before the form that a change makes existing grades stale', async () => {
    getTestCases.mockResolvedValue([testCase(1, 20, false)])
    render(<App />)

    expect(await screen.findByText(/berstatus usang/)).toHaveTextContent('Rekap nilai')
  })

  it('opens the question the Soal tab linked to', async () => {
    getQuestions.mockResolvedValue([
      { id: '21', assignmentId: '7', position: 1, title: 'Satu', description: 'a', languages: ['python'], codeRules: { constructs: [], names: [] } },
      { id: '22', assignmentId: '7', position: 2, title: 'Dua', description: 'b', languages: ['python'], codeRules: { constructs: [], names: [] } },
    ])
    getTestCases.mockResolvedValue([])
    window.history.pushState({}, '', '/lecturer/assignments/7/testcases?courseId=3&question=22')
    render(<App />)

    expect(await screen.findByRole('heading', { name: /Test case — soal 2: Dua/ })).toBeInTheDocument()
    expect(getTestCases).toHaveBeenCalledWith('22')
    expect(screen.getByLabelText('Soal')).toHaveValue('22')
  })

  it('says that nothing can be graded yet when there is no test case', async () => {
    getTestCases.mockResolvedValue([])
    render(<App />)

    expect(await screen.findByText(/Belum ada test case/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByText('0 test case, 0 tersembunyi. Nilai maksimum 0.')).toBeInTheDocument()
  })

  it('explains that there is nothing to show when the assignment has no question left', async () => {
    getQuestions.mockResolvedValue([])
    render(<App />)

    expect(await screen.findByText(/belum punya soal, jadi belum ada test case/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(getTestCases).not.toHaveBeenCalled()
  })

  it('moves focus to the form on edit and keeps the row in its place after saving', async () => {
    getTestCases.mockResolvedValue([testCase(1, 20, false), testCase(2, 30, true)])
    updateTestCase.mockResolvedValue({ ...testCase(1, 25, false) })
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Ubah tc_01' }))
    expect(screen.getByRole('heading', { name: 'Ubah test case' })).toHaveFocus()
    expect(screen.getByLabelText('Bobot')).toHaveValue(20)
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan test case' }))

    expect(await screen.findByText('Test case berhasil diperbarui.')).toBeInTheDocument()
    const rows = within(screen.getByRole('table')).getAllByRole('rowheader')
    expect(rows.map((row) => row.textContent)).toEqual(['tc_01', 'tc_02', 'Total bobot'])
    expect(screen.getByText('2 test case, 1 tersembunyi. Nilai maksimum 55.')).toBeInTheDocument()
  })

  it('no longer carries the YAML import or export of one question', async () => {
    getTestCases.mockResolvedValue([])
    render(<App />)
    await screen.findByText(/Belum ada test case/)

    expect(screen.queryByRole('button', { name: 'Ekspor YAML' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Berkas YAML (maksimal 1 MiB)')).not.toBeInTheDocument()
    expect(screen.getByText(/impor soal beserta test case-nya dari YAML di tab Soal/)).toBeInTheDocument()
  })
})
