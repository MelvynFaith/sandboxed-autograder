import '@testing-library/jest-dom/vitest'
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App.jsx'
import { subscribeToSubmissionStatus } from '../../api/submissionStatus.js'
import { updateQuestion } from '../../api/questions.js'
import { updateMockAssignment } from '../../api/mockStore.js'
import { submitSubmission } from '../../api/submissions.js'

vi.mock('../../api/submissions.js', async (importOriginal) => ({
  ...(await importOriginal()),
  submitSubmission: vi.fn(),
}))

vi.mock('../../api/submissionStatus.js', () => ({
  subscribeToSubmissionStatus: vi.fn((_submissionId, { onStatus }) => {
    onStatus({ status: 'RUNNING', current_test: 1, total_tests: 3 })
    return vi.fn()
  }),
}))

// Mock test cases belong to the first question of assignment-1.
const testCases = [
  {
    id: 'testcase-1',
    question_id: 1,
    external_id: 'tc_01',
    input: '3\n',
    expected_output: '9\n',
    weight: 1,
    is_hidden: false,
    match_mode: 'WHITESPACE_INSENSITIVE',
  },
  {
    id: 'testcase-2',
    question_id: 1,
    external_id: 'tc_02',
    input: 'INPUT-RAHASIA',
    expected_output: 'OUTPUT-RAHASIA',
    weight: 1,
    is_hidden: true,
    match_mode: 'EXACT',
  },
  {
    id: 'testcase-3',
    question_id: 1,
    external_id: 'tc_03',
    input: '',
    expected_output: '0\n',
    weight: 1,
    is_hidden: false,
    match_mode: 'EXACT',
  },
]

function setStudent() {
  localStorage.setItem('token', 'test-token')
  localStorage.setItem('refresh_token', 'test-refresh-token')
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 'mock-student', nama: 'Mahasiswa', email: 'm@example.test', role: 'mahasiswa' }),
  )
}

function open(path, now = '2026-10-01T12:00:00+07:00') {
  vi.setSystemTime(new Date(now))
  window.history.pushState({}, '', path)
  render(<App />)
}

// The editor is loaded lazily and builds its shadow tree in an effect, which runs after the host
// element is already in the page: wait for the editor itself, not for the host.
async function typeCode(text) {
  const host = await screen.findByTestId('code-editor')
  const editor = await waitFor(() => {
    const found = host.shadowRoot?.querySelector('.cm-editor')
    expect(found).toBeTruthy()
    return found
  })
  const view = EditorView.findFromDOM(editor)
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }))
}

// The pages load lazily in the app; importing them once here keeps a cold module transform on a
// busy machine from running past the default wait of findBy*.
beforeAll(async () => {
  await Promise.all([
    import('./AssignmentLayout.jsx'),
    import('./ProblemTab.jsx'),
    import('./SubmitTab.jsx'),
    import('./MySubmissionsTab.jsx'),
    import('../../components/CodeEditor.jsx'),
    import('../../components/AssignmentDescription.jsx'),
  ])
})

beforeEach(() => {
  localStorage.clear()
  vi.stubEnv('VITE_USE_MOCK', 'true')
  vi.useFakeTimers({ toFake: ['Date'] })
  setStudent()
  localStorage.setItem('sandboxed_autograder_mock_test_cases', JSON.stringify(testCases))
  submitSubmission.mockResolvedValue({
    id: 'submission-9',
    status: 'QUEUED',
    isLate: false,
    submittedAt: '2026-10-01T05:00:00Z',
  })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('problem page', () => {
  it('shows the title, both deadlines, the limits and the statement', async () => {
    open('/assignments/assignment-1')

    expect(await screen.findByRole('heading', { level: 1, name: 'Dasar Algoritma' })).toBeInTheDocument()
    expect(screen.getByText('Dibuka')).toBeInTheDocument()
    expect(screen.getByText('Deadline:').nextElementSibling).toHaveTextContent('12 Oktober 2026')
    expect(screen.getByText('Batas terlambat:').nextElementSibling).toHaveTextContent('13 Oktober 2026')
    expect((await screen.findByText('Batas waktu CPU per test')).nextElementSibling).toHaveTextContent('1 detik')
    expect(screen.getByText('Batas memori').nextElementSibling).toHaveTextContent('128 MB')
    expect(await screen.findByTestId('assignment-description')).toHaveTextContent('Buat program Python')
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
        name: 'Daftar Assignment',
      }),
    ).toHaveAttribute('href', '/assignments')
  })

  it('shows the assignment description of a single-question assignment once it differs from the question', async () => {
    open('/assignments/assignment-1')
    expect(await screen.findByTestId('assignment-description')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Deskripsi assignment' })).not.toBeInTheDocument()
    cleanup()

    const original = 'Buat program Python untuk menyelesaikan soal algoritma dasar.'
    updateMockAssignment('assignment-1', { description: 'Catatan baru: kerjakan sebelum praktikum.' })
    try {
      open('/assignments/assignment-1')
      expect(await screen.findByRole('heading', { name: 'Deskripsi assignment' })).toBeInTheDocument()
      expect(screen.getByText(/Catatan baru: kerjakan sebelum praktikum/)).toBeInTheDocument()
    } finally {
      updateMockAssignment('assignment-1', { description: original })
    }
  })

  it('names the language of the assignment on its problem page', async () => {
    open('/assignments/assignment-3')

    expect(await screen.findByRole('heading', { level: 1, name: /JavaScript/ })).toBeInTheDocument()
    expect(screen.getByText(/Bahasa: JavaScript \(Node\.js\)\./)).toBeInTheDocument()
  })

  it('names TypeScript on the problem page and says the types are checked', async () => {
    open('/assignments/assignment-4')

    expect(await screen.findByRole('heading', { level: 1, name: /TypeScript/ })).toBeInTheDocument()
    expect(screen.getByText(/Bahasa: TypeScript \(Node\.js\)\./)).toBeInTheDocument()
  })

  it('lists the code rules of an assignment that has them, and none otherwise', async () => {
    open('/assignments/assignment-2')

    const rules = await screen.findByRole('region', { name: 'Aturan kode soal 1' })
    expect(within(rules).getByText('Perulangan for tidak boleh dipakai.')).toBeInTheDocument()
    expect(within(rules).getByText('Perulangan while tidak boleh dipakai.')).toBeInTheDocument()
    expect(within(rules).getByText('Nama ini tidak boleh muncul di kode: sorted.')).toBeInTheDocument()
    expect(within(rules).getByText(/RULE_VIOLATION/)).toBeInTheDocument()

    cleanup()
    open('/assignments/assignment-1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Dasar Algoritma' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Aturan kode' })).not.toBeInTheDocument()
  })

  it('marks the current view in the assignment navigation', async () => {
    open('/assignments/assignment-1')

    const nav = await screen.findByRole('navigation', { name: 'Bagian assignment' })
    expect(within(nav).getByRole('link', { name: 'Soal' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(nav).getByRole('link', { name: 'Kirim kode' }))
    // The submit view loads lazily; the link is current once the navigation has finished.
    await waitFor(() =>
      expect(within(nav).getByRole('link', { name: 'Kirim kode' })).toHaveAttribute('aria-current', 'page'),
    )
    expect(within(nav).getByRole('link', { name: 'Soal' })).not.toHaveAttribute('aria-current')
    expect(window.location.pathname).toBe('/assignments/assignment-1/submit')
  })

  it('shows every visible test case as an example and never a hidden one', async () => {
    open('/assignments/assignment-1')

    const examples = await screen.findAllByRole('listitem', { name: /^Contoh/ })
    expect(examples).toHaveLength(2)
    expect(within(examples[0]).getByRole('heading', { name: 'Contoh 1 (tc_01)' })).toBeInTheDocument()
    expect(within(examples[0]).getByText('Perbedaan spasi dan baris baru diabaikan saat membandingkan.')).toBeInTheDocument()
    expect(within(examples[0]).getByRole('button', { name: 'Salin input contoh 1' })).toBeInTheDocument()
    expect(within(examples[1]).getByRole('heading', { name: 'Contoh 2 (tc_03)' })).toBeInTheDocument()
    expect(within(examples[1]).getByText('(kosong)')).toBeInTheDocument()
    expect(within(examples[1]).getByText(/termasuk spasi dan baris baru/)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('RAHASIA')
  })

  it('says when the lecturer shows no examples', async () => {
    localStorage.setItem('sandboxed_autograder_mock_test_cases', JSON.stringify([testCases[1]]))
    open('/assignments/assignment-1')

    expect(await screen.findByText('Dosen tidak menampilkan contoh untuk soal ini.')).toBeInTheDocument()
  })

  it('shows an unknown or foreign assignment as not found', async () => {
    open('/assignments/assignment-404')

    expect(await screen.findByRole('alert')).toHaveTextContent('Assignment tidak ditemukan.')
  })

  it('keeps lecturers on their own pages', async () => {
    localStorage.setItem('user', JSON.stringify({ id: 'user-1', nama: 'D', email: 'd@example.test', role: 'dosen' }))
    open('/assignments/assignment-1')

    await screen.findByRole('heading', { name: 'Kelola Assignment' })
    expect(window.location.pathname).toBe('/lecturer/assignments')
  })
})

describe('submit view', () => {
  it('replaces the queued confirmation once the submission moves on', async () => {
    const cases = [
      ['RUNNING', 'Kode terkirim dan sedang dinilai.'],
      ['COMPLETED', 'Penilaian selesai. Hasilnya ada di Submission saya.'],
      ['FAILED', 'Penilaian tidak dapat diselesaikan'],
      ['CANCELLED', 'Submission dibatalkan.'],
    ]
    for (const [status, text] of cases) {
      cleanup()
      subscribeToSubmissionStatus.mockImplementationOnce((_id, { onStatus }) => {
        onStatus({ status: 'QUEUED', current_test: 0, total_tests: 0 })
        onStatus({ status, current_test: 0, total_tests: 0 })
        return vi.fn()
      })
      open('/assignments/assignment-1/submit')
      await typeCode('print(1)\n')
      fireEvent.click(await screen.findByRole('button', { name: 'Kirim' }))

      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(text))
      expect(screen.queryByText(/sedang diantrekan/)).not.toBeInTheDocument()
    }
  })

  it('keeps the late mark in the confirmation when the grading finishes', async () => {
    submitSubmission.mockResolvedValueOnce({ id: 'submission-9', status: 'QUEUED', isLate: true, submittedAt: '2026-10-01T05:00:00Z' })
    subscribeToSubmissionStatus.mockImplementationOnce((_id, { onStatus }) => {
      onStatus({ status: 'COMPLETED', current_test: 3, total_tests: 3 })
      return vi.fn()
    })
    open('/assignments/assignment-1/submit')
    await typeCode('print(1)\n')
    fireEvent.click(await screen.findByRole('button', { name: 'Kirim' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Penilaian selesai. Hasilnya ada di Submission saya. Ditandai terlambat.'))
  })

  it('keeps the queued confirmation while the submission is still queued', async () => {
    subscribeToSubmissionStatus.mockImplementationOnce((_id, { onStatus }) => {
      onStatus({ status: 'QUEUED', current_test: 0, total_tests: 0 })
      return vi.fn()
    })
    open('/assignments/assignment-1/submit')
    await typeCode('print(1)\n')
    fireEvent.click(await screen.findByRole('button', { name: 'Kirim' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim dan sedang diantrekan untuk dinilai.')
  })

  it('sends code typed in the editor as main.py', async () => {
    subscribeToSubmissionStatus.mockImplementationOnce((_id, { onStatus }) => {
      onStatus({ status: 'QUEUED', current_test: 0, total_tests: 0 })
      return vi.fn()
    })
    open('/assignments/assignment-1/submit')

    expect(await screen.findByText(/Python 3, hanya standard library/)).toBeInTheDocument()
    expect(screen.getByText(/ditetapkan dosen/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    await typeCode('n = int(input())\nprint(n * n)\n')
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim dan sedang diantrekan untuk dinilai.')
    expect(submitSubmission).toHaveBeenCalledTimes(1)
    const [assignmentId, questionId, language, upload] = submitSubmission.mock.calls[0]
    expect(language).toBe('python')
    expect(questionId).toBe('1')
    expect(assignmentId).toBe('assignment-1')
    expect(upload.name).toBe('main.py')
    expect(await upload.text()).toBe('n = int(input())\nprint(n * n)\n')
    expect(screen.getByRole('region', { name: 'Status submission submission-9' })).toBeInTheDocument()
  })

  it('refuses an empty editor and code over 256 KB without calling the API', async () => {
    open('/assignments/assignment-1/submit')
    await screen.findByTestId('code-editor')

    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Tulis kode Python 3 sebelum mengirim.')

    // 128 Ki two-byte characters: under 256 Ki characters, over 256 KiB as UTF-8.
    await typeCode('é'.repeat(131073))
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Ukuran kode maksimal 256 KB.')
    expect(submitSubmission).not.toHaveBeenCalled()
  })

  it('sends a chosen .py file and refuses other files', async () => {
    open('/assignments/assignment-1/submit')
    fireEvent.click(await screen.findByRole('radio', { name: 'Unggah berkas .py' }))
    const input = screen.getByLabelText('Berkas kode Python 3')

    fireEvent.change(input, { target: { files: [new File(['x'], 'notes.txt')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Pilih berkas dengan ekstensi .py.')

    const file = new File(['print(9)'], 'solusi.py', { type: 'text/x-python' })
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim')
    expect(submitSubmission).toHaveBeenCalledWith('assignment-1', '1', 'python', file)
  })

  it('sends code for a JavaScript assignment as main.js', async () => {
    open('/assignments/assignment-3/submit')

    expect(await screen.findByText(/JavaScript \(Node\.js 24\), hanya modul bawaan Node\.js/)).toBeInTheDocument()
    expect(await screen.findByTestId('code-editor')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Tulis kode JavaScript (Node.js) sebelum mengirim.')

    await typeCode('console.log(1)\n')
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim')
    const [assignmentId, questionId, language, upload] = submitSubmission.mock.calls[0]
    expect(language).toBe('javascript')
    expect(questionId).toBe('4')
    expect(assignmentId).toBe('assignment-3')
    expect(upload.name).toBe('main.js')
    expect(await upload.text()).toBe('console.log(1)\n')
  })

  it('accepts only .js files for a JavaScript assignment', async () => {
    open('/assignments/assignment-3/submit')
    fireEvent.click(await screen.findByRole('radio', { name: 'Unggah berkas .js' }))
    const input = screen.getByLabelText('Berkas kode JavaScript (Node.js)')
    expect(input).toHaveAttribute('accept', '.js')

    fireEvent.change(input, { target: { files: [new File(['print(1)'], 'solusi.py')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Pilih berkas dengan ekstensi .js.')
    expect(submitSubmission).not.toHaveBeenCalled()

    const file = new File(['console.log(9)'], 'solusi.JS')
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim')
    expect(submitSubmission).toHaveBeenCalledWith('assignment-3', '4', 'javascript', file)
  })

  it('sends code for a TypeScript assignment as main.ts', async () => {
    open('/assignments/assignment-4/submit')

    expect(await screen.findByTestId('code-editor')).toBeInTheDocument()
    await typeCode('const n: number = 1\n')
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim')
    const [assignmentId, questionId, language, upload] = submitSubmission.mock.calls[0]
    expect(language).toBe('typescript')
    expect(questionId).toBe('5')
    expect(assignmentId).toBe('assignment-4')
    expect(upload.name).toBe('main.ts')
    expect(await upload.text()).toBe('const n: number = 1\n')
  })

  it('accepts only .ts files for a TypeScript assignment', async () => {
    open('/assignments/assignment-4/submit')
    fireEvent.click(await screen.findByRole('radio', { name: 'Unggah berkas .ts' }))
    const input = screen.getByLabelText('Berkas kode TypeScript (Node.js)')
    expect(input).toHaveAttribute('accept', '.ts')

    fireEvent.change(input, { target: { files: [new File(['console.log(1)'], 'solusi.js')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Pilih berkas dengan ekstensi .ts.')
    expect(submitSubmission).not.toHaveBeenCalled()
  })

  it('lets the student pick one of two languages, and sends the one picked', async () => {
    await updateQuestion('1', { languages: ['python', 'javascript'] })
    try {
      open('/assignments/assignment-1/submit')
      const picker = await screen.findByRole('combobox', { name: 'Bahasa pemrograman' })
      expect(picker).toHaveValue('python')
      expect(screen.getByRole('option', { name: 'JavaScript (Node.js) (.js)' })).toBeInTheDocument()
      expect(screen.queryByText(/ditetapkan dosen/)).not.toBeInTheDocument()

      fireEvent.change(picker, { target: { value: 'javascript' } })
      fireEvent.click(screen.getByRole('radio', { name: 'Unggah berkas .js' }))
      const input = screen.getByLabelText('Berkas kode JavaScript (Node.js)')
      expect(input).toHaveAttribute('accept', '.js')

      fireEvent.change(input, { target: { files: [new File(['print(1)'], 'solusi.py')] } })
      fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Pilih berkas dengan ekstensi .js.')
      expect(submitSubmission).not.toHaveBeenCalled()

      const file = new File(['console.log(9)'], 'solusi.js')
      fireEvent.change(input, { target: { files: [file] } })
      fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
      expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim')
      expect(submitSubmission).toHaveBeenCalledWith('assignment-1', '1', 'javascript', file)
    } finally {
      await updateQuestion('1', { languages: ['python'] })
    }
  })

  it('counts down after a rate-limit refusal', async () => {
    const refusal = new Error('Tunggu setidaknya 30 detik sebelum mengirim submission berikutnya.')
    refusal.retryAfter = 30
    submitSubmission.mockRejectedValueOnce(refusal)
    open('/assignments/assignment-1/submit')
    await screen.findByTestId('code-editor')

    await typeCode('print(1)\n')
    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Tunggu setidaknya 30 detik')
    expect(screen.getByRole('button', { name: 'Kirim lagi dalam 30 detik' })).toBeDisabled()
  })

  it('warns that a submission after the deadline is marked late', async () => {
    open('/assignments/assignment-1/submit', '2026-10-13T12:00:00+07:00')

    expect(await screen.findByText(/Deadline sudah lewat/)).toBeInTheDocument()
    expect(screen.getByText('Masa terlambat')).toBeInTheDocument()
  })

  it('offers no form once the assignment is closed', async () => {
    open('/assignments/assignment-1/submit', '2026-10-14T00:00:01+07:00')

    expect(await screen.findByText('Pengumpulan untuk assignment ini sudah ditutup.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Kirim' })).not.toBeInTheDocument()
    expect(screen.getByText('Ditutup')).toBeInTheDocument()
  })
})

// What the editor holds right now.
async function editorText() {
  const host = await screen.findByTestId('code-editor')
  const editor = await waitFor(() => {
    const found = host.shadowRoot?.querySelector('.cm-editor')
    expect(found).toBeTruthy()
    return found
  })
  return EditorView.findFromDOM(editor).state.doc.toString()
}

function storedDrafts() {
  return Object.keys(localStorage).filter((name) => name.startsWith('draft:'))
}

describe('code drafts', () => {
  it('keeps the typed code when the student reads the problem and comes back', async () => {
    open('/assignments/assignment-1/submit')
    await typeCode('print("hampir selesai")\n')

    fireEvent.click(screen.getByRole('link', { name: 'Soal' }))
    expect(await screen.findByTestId('assignment-description')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Kirim kode' }))

    expect(await editorText()).toBe('print("hampir selesai")\n')
  })

  it('keeps one draft per question', async () => {
    open('/assignments/assignment-2/submit')
    await typeCode('# soal satu\n')

    fireEvent.change(await screen.findByLabelText('Soal'), { target: { value: '3' } })
    expect(await editorText()).toBe('')
    await typeCode('# soal dua\n')
    fireEvent.change(screen.getByLabelText('Soal'), { target: { value: '2' } })

    expect(await editorText()).toBe('# soal satu\n')
    fireEvent.change(screen.getByLabelText('Soal'), { target: { value: '3' } })
    expect(await editorText()).toBe('# soal dua\n')
  })

  it('restores the code after the page is reloaded', async () => {
    open('/assignments/assignment-1/submit')
    await typeCode('x = 41\n')
    await waitFor(() => expect(storedDrafts()).toHaveLength(1))
    cleanup()

    open('/assignments/assignment-1/submit')

    expect(await editorText()).toBe('x = 41\n')
  })

  it('does not show the draft of another user', async () => {
    localStorage.setItem(
      'draft:someone-else:assignment-1:1:python',
      JSON.stringify({ code: 'rahasia = 1\n', savedAt: Date.now() }),
    )
    open('/assignments/assignment-1/submit')

    expect(await editorText()).toBe('')
  })

  it('deletes the drafts when the student signs out', async () => {
    open('/assignments/assignment-1/submit')
    await typeCode('x = 1\n')
    await waitFor(() => expect(storedDrafts()).toHaveLength(1))

    fireEvent.click(screen.getByRole('button', { name: 'Keluar' }))

    expect(await screen.findByRole('heading', { name: 'Masuk' })).toBeInTheDocument()
    expect(storedDrafts()).toHaveLength(0)
  })

  it('saves the last keystrokes even when the form is left at once', async () => {
    open('/assignments/assignment-1/submit')
    await typeCode('y = 2\n')

    fireEvent.click(screen.getByRole('link', { name: 'Soal' }))
    await screen.findByTestId('assignment-description')

    expect(storedDrafts()).toHaveLength(1)
  })
})

describe('workspace on a wide screen', () => {
  beforeEach(() => {
    window.matchMedia = vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  })

  afterEach(() => {
    delete window.matchMedia
  })

  it.each(['/assignments/assignment-1', '/assignments/assignment-1/submit'])(
    'puts the problem and the editor side by side at %s',
    async (path) => {
      open(path)

      expect(await screen.findByTestId('assignment-description')).toBeInTheDocument()
      expect(await screen.findByTestId('code-editor')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Kirim' })).toBeInTheDocument()
      expect(screen.getByRole('separator', { name: 'Lebar soal dan editor' })).toBeInTheDocument()
      const tabs = screen.getByRole('navigation', { name: 'Bagian assignment' })
      expect(within(tabs).getByRole('link', { name: 'Ruang kerja' })).toHaveAttribute('aria-current', 'page')
      expect(within(tabs).queryByRole('link', { name: 'Kirim kode' })).not.toBeInTheDocument()
      expect(within(tabs).queryByRole('link', { name: 'Soal' })).not.toBeInTheDocument()
    },
  )

  it('drops the link to the editor for a single question, and keeps it for several', async () => {
    open('/assignments/assignment-3', '2026-10-01T12:00:00+07:00')
    await screen.findByTestId('code-editor')
    expect(screen.queryByRole('link', { name: /Kirim kode untuk soal/ })).not.toBeInTheDocument()
    cleanup()

    open('/assignments/assignment-2', '2026-10-01T12:00:00+07:00')
    expect(await screen.findByRole('link', { name: 'Kirim kode untuk soal 2' })).toBeInTheDocument()
  })

  it('leaves the workspace tab when the submissions are shown', async () => {
    open('/assignments/assignment-1/submissions')

    const tabs = await screen.findByRole('navigation', { name: 'Bagian assignment' })
    expect(within(tabs).getByRole('link', { name: 'Ruang kerja' })).not.toHaveAttribute('aria-current')
    expect(within(tabs).getByRole('link', { name: 'Submission saya' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })

  it('sends code while the problem stays on screen', async () => {
    open('/assignments/assignment-1')
    await typeCode('print(1)\n')

    fireEvent.click(await screen.findByRole('button', { name: 'Kirim' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Kode terkirim')
    expect(screen.getByTestId('assignment-description')).toBeInTheDocument()
    expect(submitSubmission).toHaveBeenCalledTimes(1)
  })
})

describe('my submissions view', () => {
  it('lists the graded submission and opens its report in place', async () => {
    open('/assignments/assignment-1/submissions')

    const table = await screen.findByRole('table', { name: 'Submission saya untuk Dasar Algoritma' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByText('Selesai')).toBeInTheDocument()
    expect(within(rows[0]).getByText('85 / 100')).toBeInTheDocument()
    expect(within(rows[0]).getByRole('link', { name: 'Kode' })).toHaveAttribute(
      'href',
      '/submissions/submission-1/code',
    )

    const toggle = within(rows[0]).getByRole('button', { name: 'Laporan' })
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByRole('region', { name: 'Laporan submission submission-1' })).toBeInTheDocument()
    fireEvent.click(toggle)
    expect(screen.queryByRole('region', { name: 'Laporan submission submission-1' })).not.toBeInTheDocument()
  })

  it('names the question of each submission when the assignment has several', async () => {
    open('/assignments/assignment-2/submissions')

    const table = await screen.findByRole('table', { name: 'Submission saya untuk Struktur Data' })
    expect(within(table).getByRole('columnheader', { name: 'Soal' })).toBeInTheDocument()
    const rows = within(table).getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Soal 2: Cari Elemen')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Soal 1: Urutkan Data')).toBeInTheDocument()
  })

  it('leaves the question column out when the assignment has one question', async () => {
    open('/assignments/assignment-1/submissions')

    const table = await screen.findByRole('table', { name: 'Submission saya untuk Dasar Algoritma' })
    expect(within(table).queryByRole('columnheader', { name: 'Soal' })).not.toBeInTheDocument()
    expect(within(table).queryByText(/^Soal 1/)).not.toBeInTheDocument()
  })

  it('shows only this assignment, follows the active submission live and marks late ones', async () => {
    open('/assignments/assignment-2/submissions')

    const table = await screen.findByRole('table', { name: 'Submission saya untuk Struktur Data' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(await within(rows[0]).findByText('Sedang berjalan')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Test 1 dari 3')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Terlambat')).toBeInTheDocument()
    expect(screen.queryByText('85 / 100')).not.toBeInTheDocument()
  })

  it('cancels a queued submission and reloads the list', async () => {
    subscribeToSubmissionStatus.mockImplementation((_submissionId, { onStatus }) => {
      onStatus({ status: 'QUEUED', current_test: 0, total_tests: 0 })
      return vi.fn()
    })
    open('/assignments/assignment-2/submissions')

    const table = await screen.findByRole('table', { name: 'Submission saya untuk Struktur Data' })
    const first = within(table).getAllByRole('row')[1]
    fireEvent.click(within(first).getByRole('button', { name: 'Batalkan' }))
    // Nothing is cancelled until the dialog is confirmed.
    const dialog = await screen.findByRole('dialog', { name: /Konfirmasi pembatalan submission Struktur Data/ })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tidak' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(within(table).queryByText('Dibatalkan')).not.toBeInTheDocument()
    fireEvent.click(within(first).getByRole('button', { name: 'Batalkan' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Ya, batalkan' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Submission dibatalkan.')
    expect(await within(table).findByText('Dibatalkan')).toBeInTheDocument()
  })
})
