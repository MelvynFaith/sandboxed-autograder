import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App.jsx'
import { getAssignment } from '../../api/assignments.js'
import { getQuestionResourceLimit, getQuestions } from '../../api/questions.js'
import { getTestCases } from '../../api/testcases.js'

vi.mock('../../api/assignments.js', () => ({ getAssignment: vi.fn(), getAssignments: vi.fn() }))
vi.mock('../../api/courses.js', () => ({ getCourses: vi.fn() }))
vi.mock('../../api/questions.js', () => ({ getQuestions: vi.fn(), getQuestionResourceLimit: vi.fn() }))
vi.mock('../../api/testcases.js', () => ({ getTestCases: vi.fn() }))

const assignment = {
  id: '7',
  courseId: '3',
  title: 'Deret Fibonacci',
  description: 'Hitung deret.',
  deadlineAt: '2026-10-12T16:59:00.000Z',
  lateUntilAt: null,
}

const testCases = [
  { id: 'a', externalId: 'tc_open', input: '5\n', expectedOutput: '0 1 1 2 3\n', hidden: false, matchMode: 'EXACT' },
  { id: 'b', externalId: 'tc_secret', input: 'RAHASIA-INPUT', expectedOutput: 'RAHASIA-OUTPUT', hidden: true, matchMode: 'EXACT' },
]

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('token', 'token')
  localStorage.setItem('refresh_token', 'refresh')
  localStorage.setItem('user', JSON.stringify({ id: 'u1', nama: 'Dosen', email: 'd@example.test', role: 'dosen' }))
  getAssignment.mockResolvedValue(assignment)
  getQuestions.mockResolvedValue([
    {
      id: '21',
      assignmentId: '7',
      position: 1,
      title: 'Deret Fibonacci',
      description: 'Hitung deret.',
      languages: ['python'],
      codeRules: { constructs: [], names: [] },
    },
  ])
  getQuestionResourceLimit.mockResolvedValue({
    cpuTimeMs: 1000,
    memoryMb: 128,
    maxProcesses: 16,
    timeoutS: 5,
    maxOutputBytes: 65536,
    tmpfsSizeMb: 64,
  })
  getTestCases.mockResolvedValue(testCases)
  window.history.pushState({}, '', '/lecturer/assignments/7/preview?courseId=3')
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('student preview', () => {
  it('shows the problem as a student sees it, with the visible examples only', async () => {
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Soal 1: Deret Fibonacci' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Contoh 1 (tc_open)' })).toBeInTheDocument()
    expect(screen.getByText(/0 1 1 2 3/)).toBeInTheDocument()
    // A hidden test case is not an example: neither its name nor its data is on the page.
    expect(screen.queryByText(/tc_secret/)).not.toBeInTheDocument()
    expect(screen.queryByText(/RAHASIA/)).not.toBeInTheDocument()
    expect(screen.getByText(/test case tersembunyi tidak tampil/i)).toBeInTheDocument()
  })

  it('offers nothing to submit and is a tab of the assignment', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Soal 1: Deret Fibonacci' })

    expect(screen.queryByRole('link', { name: /Kirim kode/ })).not.toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Bagian assignment' }))
    expect(tabs.getByRole('link', { name: 'Pratinjau' })).toHaveAttribute('aria-current', 'page')
    expect(tabs.getByRole('link', { name: 'Pratinjau' })).toHaveAttribute(
      'href',
      '/lecturer/assignments/7/preview?courseId=3',
    )
  })

  it('opens from the tab and says so when there is no visible example', async () => {
    getTestCases.mockResolvedValue([testCases[1]])
    window.history.pushState({}, '', '/lecturer/assignments/7?courseId=3')
    render(<App />)
    const tabs = within(await screen.findByRole('navigation', { name: 'Bagian assignment' }))

    fireEvent.click(tabs.getByRole('link', { name: 'Pratinjau' }))

    expect(await screen.findByText('Dosen tidak menampilkan contoh untuk soal ini.')).toBeInTheDocument()
    expect(screen.queryByText(/RAHASIA/)).not.toBeInTheDocument()
  })
})
