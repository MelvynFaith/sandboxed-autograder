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
  exportTestCasesYaml: vi.fn(),
  getTestCases: vi.fn(),
  importTestCasesYaml: vi.fn(),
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

  it('says that nothing can be graded yet when there is no test case', async () => {
    getTestCases.mockResolvedValue([])
    render(<App />)

    expect(await screen.findByText(/Belum ada test case/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByText('0 test case, 0 tersembunyi. Nilai maksimum 0.')).toBeInTheDocument()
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
})
