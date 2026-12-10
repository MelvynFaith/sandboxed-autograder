import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.jsx'
import { getAssignment } from '../api/assignments.js'
import {
  createLecturerAssignment,
  deleteLecturerAssignment,
  updateLecturerAssignment,
} from '../api/lecturerAssignments.js'
import {
  getQuestionResourceLimit,
  getQuestions,
  updateQuestion,
  updateQuestionResourceLimit,
} from '../api/questions.js'
import {
  createTestCase,
  deleteTestCase,
  exportTestCasesYaml,
  getTestCases,
  importTestCasesYaml,
  updateTestCase,
} from '../api/testcases.js'

const deadlineAt = '2026-10-12T16:59:00.000Z' // 2026-10-12 23:59 WIB
const lateUntilAt = '2026-10-13T16:59:00.000Z' // 2026-10-13 23:59 WIB

vi.mock('../api/assignments.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getAssignment: vi.fn(),
}))

vi.mock('../api/lecturerAssignments.js', () => ({
  createLecturerAssignment: vi.fn(),
  deleteLecturerAssignment: vi.fn(),
  updateLecturerAssignment: vi.fn(),
}))

vi.mock('../api/questions.js', () => ({
  createQuestion: vi.fn(),
  deleteQuestion: vi.fn(),
  getQuestionResourceLimit: vi.fn(),
  getQuestions: vi.fn(),
  updateQuestion: vi.fn(),
  updateQuestionResourceLimit: vi.fn(),
}))

// The one question of the assignment that the tests open; its id is the one the test-case calls use.
const question = {
  id: 'question-1',
  questionId: 'question-1',
  position: 1,
  title: 'Latihan Algoritma',
  description: 'Latihan dasar',
  languages: ['python'],
  codeRules: { constructs: [], names: [] },
}

vi.mock('../api/testcases.js', () => ({
  createTestCase: vi.fn(),
  deleteTestCase: vi.fn(),
  exportTestCasesYaml: vi.fn(),
  getTestCases: vi.fn(),
  importTestCasesYaml: vi.fn(),
  updateTestCase: vi.fn(),
}))

function setUser(role = 'dosen') {
  localStorage.setItem('token', 'lecturer-token')
  localStorage.setItem('refresh_token', 'lecturer-refresh-token')
  localStorage.setItem(
    'user',
    JSON.stringify({
      id: 'user-1',
      nama: 'Test User',
      email: 'test@example.test',
      role,
    }),
  )
}

async function fillAssignmentForm({ deadlines = true } = {}) {
  await screen.findByLabelText('Judul')
  fireEvent.change(screen.getByLabelText('Judul'), { target: { value: 'Latihan Algoritma' } })
  fireEvent.change(screen.getByLabelText('Deskripsi'), {
    target: { value: 'Latihan dasar' },
  })
  if (deadlines) {
    fireEvent.change(screen.getByLabelText('Deadline'), {
      target: { value: '2026-10-12T23:59' },
    })
    fireEvent.change(screen.getByLabelText('Batas akhir keterlambatan'), {
      target: { value: '2026-10-13T23:59' },
    })
  }
  fireEvent.change(screen.getByLabelText('Batas waktu CPU (ms)'), {
    target: { value: '1000' },
  })
  fireEvent.change(screen.getByLabelText('Batas memori (MB)'), {
    target: { value: '64' },
  })
  fireEvent.change(screen.getByLabelText('Jumlah proses maksimum'), {
    target: { value: '4' },
  })
  fireEvent.change(screen.getByLabelText('Waktu maksimum (detik)'), {
    target: { value: '5' },
  })
  fireEvent.change(screen.getByLabelText('Output maksimum (byte)'), {
    target: { value: '1048576' },
  })
  fireEvent.change(screen.getByLabelText('Ukuran tmpfs (MB)'), { target: { value: '32' } })
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/lecturer/assignments/new?courseId=course-1')
  vi.stubEnv('VITE_USE_MOCK', 'true')
  createLecturerAssignment.mockResolvedValue({
    id: 'assignment-1',
    courseId: 'course-1',
    title: 'Latihan Algoritma',
    description: 'Latihan dasar',
    deadlineAt,
    lateUntilAt,
  })
  getAssignment.mockResolvedValue({
    id: 'assignment-1',
    courseId: 'course-1',
    title: 'Latihan Algoritma',
    description: 'Latihan dasar',
    deadlineAt,
    lateUntilAt,
  })
  createTestCase.mockResolvedValue({ id: 'testcase-1', questionId: 'question-1' })
  getQuestions.mockResolvedValue([question])
  exportTestCasesYaml.mockResolvedValue({
    blob: new Blob(['schema_version: 1\n']),
    filename: 'testcases-question-1.yaml',
  })
  getTestCases.mockResolvedValue([])
  getQuestionResourceLimit.mockResolvedValue({
    cpu_time_ms: 1000,
    memory_mb: 64,
    max_processes: 4,
    timeout_s: 5,
    max_output_bytes: 1048576,
    tmpfs_size_mb: 32,
  })
  importTestCasesYaml.mockResolvedValue({ created: 2, updated: 1 })
  updateQuestionResourceLimit.mockResolvedValue({})
  updateQuestion.mockResolvedValue(question)
  updateLecturerAssignment.mockResolvedValue({
    id: 'assignment-1',
    courseId: 'course-1',
    title: 'Latihan Algoritma',
    description: 'Latihan dasar',
    deadlineAt,
    lateUntilAt,
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('lecturer assignment pages', () => {
  it('creates a practice assignment that is always open and not graded', async () => {
    setUser()
    render(<App />)
    await screen.findByLabelText('Judul')
    // A graded assignment has to have deadlines: there is no way to leave them out.
    expect(screen.queryByLabelText('Tanpa deadline (selalu dibuka)')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /Latihan/ }))
    expect(screen.getByLabelText('Tanpa deadline (selalu dibuka)')).toBeChecked()
    expect(screen.queryByLabelText('Deadline')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Jumlah percobaan per mahasiswa')).not.toBeInTheDocument()
    await fillAssignmentForm({ deadlines: false })
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    await waitFor(() => expect(createLecturerAssignment).toHaveBeenCalledTimes(1))
    const [, payload] = createLecturerAssignment.mock.calls[0]
    expect(payload).toMatchObject({ kind: 'PRACTICE', deadline_at: null, late_until_at: null })
    expect(payload).not.toHaveProperty('max_attempts')
  })

  it('needs an attempt limit for a pre-test and sends it with the deadlines', async () => {
    setUser()
    render(<App />)
    await screen.findByLabelText('Judul')
    fireEvent.click(screen.getByRole('radio', { name: /Pre-test/ }))
    // The lecturer chooses to give it deadlines after all.
    fireEvent.click(screen.getByLabelText('Tanpa deadline (selalu dibuka)'))
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    expect(createLecturerAssignment).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/Jumlah percobaan per mahasiswa/), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await waitFor(() => expect(createLecturerAssignment).toHaveBeenCalledTimes(1))
    expect(createLecturerAssignment.mock.calls[0][1]).toMatchObject({
      kind: 'PRETEST',
      max_attempts: 3,
      deadline_at: deadlineAt,
      late_until_at: lateUntilAt,
    })
  })

  it('creates an assignment together with its resource limits', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    expect(await screen.findByRole('heading', { name: 'Tambah test case' })).toBeInTheDocument()
    expect(createLecturerAssignment).toHaveBeenCalledWith(
      'course-1',
      {
        title: 'Latihan Algoritma',
        description: 'Latihan dasar',
        deadline_at: deadlineAt,
        kind: 'GRADED',
        late_until_at: lateUntilAt,
        code_rules: { constructs: [], names: [] },
        languages: ['python'],
      },
      {
        cpu_time_ms: 1000,
        memory_mb: 64,
        max_processes: 4,
        timeout_s: 5,
        max_output_bytes: 1048576,
        tmpfs_size_mb: 32,
      },
    )
    expect(updateQuestionResourceLimit).not.toHaveBeenCalled()
    const status = await screen.findByRole('status')
    await waitFor(() => expect(status).toHaveFocus())
    expect(window.location.pathname).toBe('/lecturer/assignments/assignment-1/testcases')

    fireEvent.click(screen.getByRole('link', { name: 'Pengaturan' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Ubah assignment' })).toBeInTheDocument()
      expect(screen.getByLabelText('Judul')).toHaveValue('Latihan Algoritma')
      expect(screen.queryByLabelText('Ukuran tmpfs (MB)')).not.toBeInTheDocument()
    })
  }, 15_000)

  it('sends the code rules chosen in the form', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    expect(screen.getByRole('group', { name: 'Konstruksi yang dilarang' })).toBeInTheDocument()
    for (const name of [/^Perulangan for/, /^Perulangan while/, /^import/]) {
      expect(screen.getByRole('checkbox', { name })).not.toBeChecked()
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /^Perulangan for/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /^import/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /^import/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /^Comprehension/ }))
    fireEvent.change(screen.getByLabelText('Library atau fungsi yang dilarang'), {
      target: { value: 'sorted, sum  sorted' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    await screen.findByRole('heading', { name: 'Tambah test case' })
    expect(createLecturerAssignment.mock.calls[0][1].code_rules).toEqual({
      constructs: ['for', 'comprehension'],
      names: ['sorted', 'sum'],
    })
  }, 15_000)

  it('refuses a forbidden name that is not a Python identifier', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.change(screen.getByLabelText('Library atau fungsi yang dilarang'), { target: { value: 'os.path' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('"os.path" bukan nama pengenal Python')
    expect(createLecturerAssignment).not.toHaveBeenCalled()
  })

  it('fills the code rules of a question back into its form and can clear them', async () => {
    setUser()
    getQuestions.mockResolvedValue([{ ...question, codeRules: { constructs: ['while'], names: ['eval', 'map'] } }])
    window.history.pushState({}, '', '/lecturer/assignments/assignment-1/questions?courseId=course-1')
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Ubah soal 1' }))
    await screen.findByRole('button', { name: 'Simpan soal' })
    expect(screen.getByRole('checkbox', { name: /^Perulangan while/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /^Perulangan for/ })).not.toBeChecked()
    expect(screen.getByLabelText('Library atau fungsi yang dilarang')).toHaveValue('eval, map')

    fireEvent.click(screen.getByRole('checkbox', { name: /^Perulangan while/ }))
    fireEvent.change(screen.getByLabelText('Library atau fungsi yang dilarang'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan soal' }))

    await screen.findByText('Soal berhasil diperbarui.')
    expect(updateQuestion.mock.lastCall[1].code_rules).toEqual({ constructs: [], names: [] })
  }, 15_000)

  it('lets the lecturer pick languages, and hides code rules unless Python is the only one', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    const group = screen.getByRole('group', { name: 'Bahasa yang diterima' })
    const python = within(group).getByRole('checkbox', { name: /^Python/ })
    expect(python).toBeChecked()
    expect(python).toBeEnabled()
    expect(screen.queryByText('Aturan kode hanya tersedia jika Python satu-satunya bahasa.')).not.toBeInTheDocument()

    // A rule is typed while Python is alone; taking a second language hides the rules, with a short reason.
    fireEvent.click(screen.getByRole('checkbox', { name: /^Perulangan for/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /^JavaScript/ }))
    expect(screen.queryByRole('group', { name: 'Konstruksi yang dilarang' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Library atau fungsi yang dilarang')).not.toBeInTheDocument()
    expect(screen.getByText('Aturan kode hanya tersedia jika Python satu-satunya bahasa.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    // The hidden rule is not sent: the API refuses rules on a question with another language.
    await screen.findByRole('heading', { name: 'Tambah test case' })
    const payload = createLecturerAssignment.mock.calls[0][1]
    expect(payload.languages).toEqual(['python', 'javascript'])
    expect(payload.code_rules).toEqual({ constructs: [], names: [] })
  }, 15_000)

  it('saves JavaScript alone, without the code rules section', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('checkbox', { name: /^JavaScript/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /^Python/ }))
    expect(screen.queryByRole('heading', { name: 'Aturan kode' })).not.toBeInTheDocument()
    expect(screen.queryByText('Aturan kode hanya tersedia jika Python satu-satunya bahasa.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    await screen.findByRole('heading', { name: 'Tambah test case' })
    const payload = createLecturerAssignment.mock.calls[0][1]
    expect(payload.languages).toEqual(['javascript'])
    expect(payload.code_rules).toEqual({ constructs: [], names: [] })
  }, 15_000)

  it('lets every language be unchecked, and refuses to create an assignment without one', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    const python = within(screen.getByRole('group', { name: 'Bahasa yang diterima' })).getByRole('checkbox', {
      name: /^Python/,
    })
    fireEvent.click(python)
    expect(python).not.toBeChecked()
    expect(screen.queryByRole('group', { name: 'Konstruksi yang dilarang' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pilih minimal satu bahasa untuk soal ini.')
    expect(createLecturerAssignment).not.toHaveBeenCalled()

    // Checking a language again lets the same form go through.
    fireEvent.click(python)
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Tambah test case' })
    expect(createLecturerAssignment.mock.calls[0][1].languages).toEqual(['python'])
  }, 15_000)

  it('lets the only language of an existing question be unchecked and refuses to save it empty', async () => {
    setUser()
    getQuestions.mockResolvedValue([{ ...question, languages: ['javascript'] }])
    window.history.pushState({}, '', '/lecturer/assignments/assignment-1/questions?courseId=course-1')
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Ubah soal 1' }))
    await screen.findByRole('button', { name: 'Simpan soal' })
    const javascript = screen.getByRole('checkbox', { name: /^JavaScript/ })
    expect(javascript).toBeEnabled()
    fireEvent.click(javascript)
    expect(javascript).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Simpan soal' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pilih minimal satu bahasa untuk soal ini.')
    expect(updateQuestion).not.toHaveBeenCalled()
  }, 15_000)

  it('rejects non-positive resource limits', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.change(screen.getByLabelText('Batas memori (MB)'), {
      target: { value: '0' },
    })
    fireEvent.submit(screen.getByRole('heading', { name: 'Buat assignment' }).closest('form'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Semua batas sumber daya harus berupa bilangan bulat positif.',
    )
    expect(createLecturerAssignment).not.toHaveBeenCalled()
  })

  it('starts the first question from the Python limits and follows Node.js until they are changed', async () => {
    setUser()
    render(<App />)
    await screen.findByRole('heading', { name: 'Buat assignment' })

    expect(screen.getByLabelText('Batas memori (MB)')).toHaveValue(128)
    expect(screen.getByLabelText('Jumlah proses maksimum')).toHaveValue(8)
    fireEvent.click(screen.getByRole('checkbox', { name: /TypeScript/ }))
    expect(screen.getByLabelText('Batas memori (MB)')).toHaveValue(256)
    expect(screen.getByLabelText('Jumlah proses maksimum')).toHaveValue(16)
  })

  it('rejects decimal resource limits', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.change(screen.getByLabelText('Batas waktu CPU (ms)'), {
      target: { value: '1000.5' },
    })
    fireEvent.submit(screen.getByRole('heading', { name: 'Buat assignment' }).closest('form'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Semua batas sumber daya harus berupa bilangan bulat positif.',
    )
    expect(createLecturerAssignment).not.toHaveBeenCalled()
  })

  it('requires late submission cutoff to be at or after the deadline', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.change(screen.getByLabelText('Batas akhir keterlambatan'), {
      target: { value: '2026-10-11T23:59' },
    })
    fireEvent.submit(screen.getByRole('heading', { name: 'Buat assignment' }).closest('form'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Batas akhir keterlambatan harus sama dengan atau setelah deadline.',
    )
    expect(createLecturerAssignment).not.toHaveBeenCalled()
  })

  it('keeps a failed create in create mode so a retry creates it once', async () => {
    setUser()
    createLecturerAssignment.mockRejectedValueOnce(
      new Error('resource_limit wajib diisi dengan batas sumber daya yang valid.'),
    )
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'resource_limit wajib diisi dengan batas sumber daya yang valid.',
    )
    expect(screen.getByRole('heading', { name: 'Buat assignment' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))

    expect(await screen.findByText('Assignment berhasil dibuat.')).toBeInTheDocument()
    expect(createLecturerAssignment).toHaveBeenCalledTimes(2)
    expect(updateLecturerAssignment).not.toHaveBeenCalled()
  })

  it('edits the assignment settings, then a question limit, retrying a failed limit save', async () => {
    setUser()
    window.history.pushState({}, '', '/lecturer/assignments/assignment-1?courseId=course-1')
    render(<App />)

    fireEvent.change(await screen.findByLabelText('Judul'), { target: { value: 'Latihan Lanjutan' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }))
    await screen.findByText('Assignment berhasil diperbarui.')
    expect(updateLecturerAssignment).toHaveBeenLastCalledWith(
      'assignment-1',
      expect.objectContaining({ title: 'Latihan Lanjutan' }),
    )
    // Questions own their languages and code rules: the assignment payload carries neither.
    expect(updateLecturerAssignment.mock.lastCall[1]).not.toHaveProperty('code_rules')
    expect(updateLecturerAssignment.mock.lastCall[1]).not.toHaveProperty('languages')

    fireEvent.click(screen.getByRole('link', { name: 'Soal' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah soal 1' }))
    await screen.findByRole('button', { name: 'Simpan soal' })
    fireEvent.change(screen.getByLabelText('Batas waktu CPU (ms)'), { target: { value: '2000' } })
    updateQuestionResourceLimit.mockRejectedValueOnce(new Error('Batas sumber daya gagal disimpan.'))
    fireEvent.click(screen.getByRole('button', { name: 'Simpan soal' }))
    await screen.findByText('Batas sumber daya gagal disimpan.')

    fireEvent.click(screen.getByRole('button', { name: 'Simpan soal' }))
    await screen.findByText('Soal berhasil diperbarui.')
    expect(updateQuestionResourceLimit).toHaveBeenCalledTimes(2)
    expect(updateQuestionResourceLimit).toHaveBeenLastCalledWith(
      'question-1',
      expect.objectContaining({ cpu_time_ms: 2000 }),
    )
  }, 15_000)

  it('rejects tmpfs limits that exceed the memory constraint', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.change(screen.getByLabelText('Batas memori (MB)'), {
      target: { value: '47' },
    })
    fireEvent.submit(screen.getByRole('heading', { name: 'Buat assignment' }).closest('form'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ukuran tmpfs ditambah 16 MB tidak boleh melebihi batas memori.',
    )
    await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus())
    screen.getByRole('button', { name: 'Buat assignment' }).focus()
    fireEvent.submit(screen.getByRole('heading', { name: 'Buat assignment' }).closest('form'))
    expect(screen.getByRole('alert')).toHaveFocus()
    expect(createLecturerAssignment).not.toHaveBeenCalled()
  })

  it('rejects an output limit that does not fit twice in tmpfs', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.change(screen.getByLabelText('Batas memori (MB)'), {
      target: { value: '32' },
    })
    fireEvent.change(screen.getByLabelText('Ukuran tmpfs (MB)'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Output maksimum (byte)'), {
      target: { value: '524288' },
    })
    fireEvent.submit(screen.getByRole('heading', { name: 'Buat assignment' }).closest('form'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Dua kali batas output harus lebih kecil dari ukuran tmpfs dalam byte.',
    )
    expect(createLecturerAssignment).not.toHaveBeenCalled()
  })

  it('adds a test case with the entity field names', async () => {
    setUser('admin')
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Tambah test case' })

    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '2 3' } })
    fireEvent.change(screen.getByLabelText('Keluaran yang diharapkan'), {
      target: { value: '5' },
    })
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('ID eksternal (opsional)'), {
      target: { value: 'tc_01' },
    })
    fireEvent.change(screen.getByLabelText('Mode pencocokan output'), {
      target: { value: 'EXACT' },
    })
    fireEvent.click(screen.getByLabelText('Test case tersembunyi'))
    fireEvent.click(screen.getByRole('button', { name: 'Tambah test case' }))

    expect(await screen.findByText('Test case berhasil ditambahkan.')).toHaveAttribute(
      'role',
      'status',
    )
    expect(createTestCase).toHaveBeenCalledWith('question-1', {
      external_id: 'tc_01',
      input: '2 3',
      expected_output: '5',
      weight: 10,
      is_hidden: true,
      match_mode: 'EXACT',
    })
  })

  it('allows the server to generate an optional external ID', async () => {
    setUser()
    createTestCase.mockResolvedValue({
      id: 'testcase-1',
      questionId: 'question-1',
      externalId: 'tc_01',
      input: '1',
      expectedOutput: '1',
      weight: 1,
      hidden: false,
      matchMode: 'EXACT',
    })
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Tambah test case' })
    expect(screen.getByLabelText('Mode pencocokan output')).toHaveValue('WHITESPACE_INSENSITIVE')
    expect(screen.getByText(/EXACT membandingkan keluaran apa adanya/))
      .toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Keluaran yang diharapkan'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tambah test case' }))

    expect(await screen.findByText('Test case berhasil ditambahkan.')).toBeInTheDocument()
    expect(createTestCase).toHaveBeenCalledWith('question-1', expect.objectContaining({
      external_id: '',
      weight: 1,
    }))
  })

  // #129: a lecturer who types "9" without a trailing newline and leaves the mode alone must not
  // fail every correct submission, and EXACT stays a choice that is sent as chosen.
  it('sends WHITESPACE_INSENSITIVE unless the lecturer picks EXACT', async () => {
    setUser()
    createTestCase.mockResolvedValue({
      id: 'testcase-1',
      questionId: 'question-1',
      externalId: 'tc_01',
      input: '3',
      expectedOutput: '9',
      weight: 1,
      hidden: false,
      matchMode: 'WHITESPACE_INSENSITIVE',
    })
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Tambah test case' })

    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Keluaran yang diharapkan'), { target: { value: '9' } })
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tambah test case' }))
    await screen.findByText('Test case berhasil ditambahkan.')
    expect(createTestCase).toHaveBeenLastCalledWith('question-1', expect.objectContaining({
      expected_output: '9',
      match_mode: 'WHITESPACE_INSENSITIVE',
    }))
    expect(screen.getByLabelText('Mode pencocokan output')).toHaveValue('WHITESPACE_INSENSITIVE')

    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Keluaran yang diharapkan'), {
      target: { value: '9\n' },
    })
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Mode pencocokan output'), { target: { value: 'EXACT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tambah test case' }))
    await waitFor(() => expect(createTestCase).toHaveBeenCalledTimes(2))
    expect(createTestCase).toHaveBeenLastCalledWith('question-1', expect.objectContaining({
      expected_output: '9\n',
      match_mode: 'EXACT',
    }))
  })

  it('shows duplicate external-ID errors from the backend', async () => {
    setUser()
    createTestCase.mockRejectedValueOnce(
      new Error('ID eksternal test case sudah digunakan pada assignment ini.'),
    )
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Tambah test case' })
    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Keluaran yang diharapkan'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('ID eksternal (opsional)'), {
      target: { value: 'tc_01' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Tambah test case' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ID eksternal test case sudah digunakan pada assignment ini.',
    )
    await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus())
  })

  it('updates and deletes a test case with confirmation', async () => {
    setUser()
    createTestCase.mockResolvedValue({
      id: 'testcase-1',
      questionId: 'question-1',
      externalId: 'tc_01',
      input: '1',
      expectedOutput: '1',
      weight: 1,
      hidden: false,
      matchMode: 'EXACT',
    })
    updateTestCase.mockResolvedValue({
      id: 'testcase-1',
      questionId: 'question-1',
      externalId: 'tc_01',
      input: '2',
      expectedOutput: '2',
      weight: 2,
      hidden: true,
      matchMode: 'WHITESPACE_INSENSITIVE',
    })
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Tambah test case' })
    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Keluaran yang diharapkan'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tambah test case' }))
    await screen.findByRole('rowheader', { name: 'tc_01' })

    fireEvent.click(screen.getByRole('button', { name: 'Ubah tc_01' }))
    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('Keluaran yang diharapkan'), {
      target: { value: '2' },
    })
    fireEvent.change(screen.getByLabelText('Bobot'), { target: { value: '2' } })
    fireEvent.click(screen.getByLabelText('Test case tersembunyi'))
    fireEvent.change(screen.getByLabelText('Mode pencocokan output'), {
      target: { value: 'WHITESPACE_INSENSITIVE' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan test case' }))
    expect(await screen.findByText('Test case berhasil diperbarui.')).toBeInTheDocument()
    expect(updateTestCase).toHaveBeenCalledWith('testcase-1', expect.objectContaining({
      input: '2',
      expected_output: '2',
      weight: 2,
      is_hidden: true,
      match_mode: 'WHITESPACE_INSENSITIVE',
    }))

    fireEvent.click(screen.getByRole('button', { name: 'Hapus tc_01' }))
    const dialog = screen.getByRole('dialog', { name: 'Konfirmasi penghapusan test case tc_01' })
    expect(dialog).toHaveTextContent('menjadi usang sampai dinilai ulang')
    expect(within(dialog).getByRole('button', { name: 'Batal' })).toHaveFocus()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hapus' }))
    expect(await screen.findByText('Test case berhasil dihapus.')).toBeInTheDocument()
    expect(deleteTestCase).toHaveBeenCalledWith('testcase-1')
    expect(screen.queryByRole('rowheader', { name: 'tc_01' })).not.toBeInTheDocument()
  })

  it('shows the question count of each assignment in the list', async () => {
    setUser()
    window.history.pushState({}, '', '/lecturer/assignments')
    render(<App />)

    const table = await screen.findByRole('table', { name: 'Assignment pada Course yang dipilih' })
    expect(within(table).getByRole('columnheader', { name: 'Soal' })).toBeInTheDocument()
    expect(within(table).getByText('2 soal')).toBeInTheDocument()
  })

  it('confirms assignment deletion and supports Escape to dismiss the dialog', async () => {
    setUser()
    window.history.pushState({}, '', '/lecturer/assignments')
    render(<App />)
    const deleteButton = await screen.findAllByRole('button', { name: /^Hapus / })
    fireEvent.click(deleteButton[0])

    const dialog = screen.getByRole('dialog', { name: /^Konfirmasi penghapusan assignment \S/ })
    expect(dialog).toHaveTextContent('Assignment yang sudah punya submission tidak dapat dihapus.')
    const cancelButton = within(dialog).getByRole('button', { name: 'Batal' })
    const confirmButton = within(dialog).getByRole('button', { name: 'Hapus' })
    expect(cancelButton).toHaveFocus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(confirmButton).toHaveFocus()
    cancelButton.focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(confirmButton).toHaveFocus()
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(cancelButton).toHaveFocus()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(deleteButton[0]).toHaveFocus()

    fireEvent.click(deleteButton[0])
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hapus' }))
    expect(await screen.findByText('Assignment berhasil dihapus.')).toBeInTheDocument()
    expect(deleteLecturerAssignment).toHaveBeenCalledWith('assignment-1')
  })

  it('imports a YAML file and reports backend validation errors', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Test case — soal 1: Latihan Algoritma' })

    const document = 'schema_version: 1\ntest_cases: []\n'
    const file = new File([document], 'testcases.yaml', { type: 'application/yaml' })
    Object.defineProperty(file, 'text', { value: async () => document })
    fireEvent.change(screen.getByLabelText('Berkas YAML (maksimal 1 MiB)'), {
      target: { files: [file] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Impor YAML' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Impor YAML selesai: 2 dibuat, 1 diperbarui.',
    )
    expect(importTestCasesYaml).toHaveBeenCalledWith('question-1', document)

    importTestCasesYaml.mockRejectedValueOnce(
      new Error('test_cases[0].weight harus berupa bilangan positif.'),
    )
    const invalidFile = new File([document], 'invalid-testcases.yaml', {
      type: 'application/yaml',
    })
    Object.defineProperty(invalidFile, 'text', { value: async () => document })
    fireEvent.change(screen.getByLabelText('Berkas YAML (maksimal 1 MiB)'), {
      target: { files: [invalidFile] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Impor YAML' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'test_cases[0].weight harus berupa bilangan positif.',
    )
  })

  it('downloads the exported YAML document for the selected assignment', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Test case — soal 1: Latihan Algoritma' })

    const createObjectURL = vi.fn(() => 'blob:yaml-export')
    const revokeObjectURL = vi.fn()
    const MockURL = class extends URL {}
    MockURL.createObjectURL = createObjectURL
    MockURL.revokeObjectURL = revokeObjectURL
    vi.stubGlobal('URL', MockURL)
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Ekspor YAML' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Test case berhasil diekspor sebagai YAML.',
    )
    expect(exportTestCasesYaml).toHaveBeenCalledWith('question-1')
    expect(anchorClick).toHaveBeenCalledOnce()
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:yaml-export')
  })

  it('rejects YAML files larger than the backend request limit', async () => {
    setUser()
    render(<App />)
    await fillAssignmentForm()
    fireEvent.click(screen.getByRole('button', { name: 'Buat assignment' }))
    await screen.findByRole('heading', { name: 'Test case — soal 1: Latihan Algoritma' })

    const file = new File([new Uint8Array(1024 * 1024 + 1)], 'too-large.yaml')
    fireEvent.change(screen.getByLabelText('Berkas YAML (maksimal 1 MiB)'), {
      target: { files: [file] },
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Berkas YAML maksimal 1 MiB.')
    expect(importTestCasesYaml).not.toHaveBeenCalled()
  })

  it('redirects students away from lecturer assignment management', async () => {
    setUser('mahasiswa')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Daftar Assignment' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Kelola Assignment' })).not.toBeInTheDocument()
    expect(createLecturerAssignment).not.toHaveBeenCalled()
    expect(getTestCases).not.toHaveBeenCalled()
  })
})
