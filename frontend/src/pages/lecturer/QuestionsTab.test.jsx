import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App.jsx'
import { exportAssignmentYaml, getQuestionImportTemplate, importAssignmentYaml } from '../../api/assignmentYaml.js'
import { getAssignment } from '../../api/assignments.js'
import {
  createQuestion,
  deleteQuestion,
  getQuestionResourceLimit,
  getQuestions,
  updateQuestion,
  updateQuestionResourceLimit,
} from '../../api/questions.js'

vi.mock('../../api/assignments.js', () => ({ getAssignment: vi.fn() }))
vi.mock('../../api/assignmentYaml.js', () => ({
  exportAssignmentYaml: vi.fn(),
  getQuestionImportTemplate: vi.fn(),
  importAssignmentYaml: vi.fn(),
}))
vi.mock('../../api/questions.js', () => ({
  createQuestion: vi.fn(),
  deleteQuestion: vi.fn(),
  getQuestionResourceLimit: vi.fn(),
  getQuestions: vi.fn(),
  updateQuestion: vi.fn(),
  updateQuestionResourceLimit: vi.fn(),
}))

const limits = {
  cpu_time_ms: 1000,
  memory_mb: 128,
  max_processes: 8,
  timeout_s: 5,
  max_output_bytes: 65536,
  tmpfs_size_mb: 32,
}

const question = (id, position, title, languages = ['python'], codeRules = { constructs: [], names: [] }) => ({
  id: String(id),
  assignmentId: '7',
  position,
  title,
  description: `Soal ${title}.`,
  languages,
  codeRules,
})

const questions = [
  question(21, 1, 'Deret Fibonacci'),
  question(22, 2, 'Urutkan Data', ['python'], { constructs: ['for'], names: ['sorted'] }),
  question(23, 3, 'Hitung Kata', ['python', 'javascript']),
]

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
    title: 'Latihan Dasar',
    description: 'Tiga soal.',
    deadlineAt: '2026-10-12T16:59:00.000Z',
    lateUntilAt: '2026-10-13T16:59:00.000Z',
  })
  getQuestions.mockResolvedValue(questions)
  getQuestionResourceLimit.mockResolvedValue(limits)
  window.history.pushState({}, '', '/lecturer/assignments/7/questions?courseId=3')
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const openTable = () => screen.findByRole('table', { name: /Soal assignment/ })

// Fills the form that "Tambah soal" opens with valid values; a test overrides what it wants to break.
function fillCreateForm({ title = 'Soal baru', description = 'Hitung jumlahnya.' } = {}) {
  fireEvent.change(screen.getByLabelText('Judul'), { target: { value: title } })
  fireEvent.change(screen.getByLabelText('Deskripsi'), { target: { value: description } })
  const values = {
    'Batas waktu CPU (ms)': '2000',
    'Batas memori (MB)': '128',
    'Jumlah proses maksimum': '8',
    'Waktu maksimum (detik)': '5',
    'Output maksimum (byte)': '65536',
    'Ukuran tmpfs (MB)': '32',
  }
  for (const [label, value] of Object.entries(values)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
}

describe('question test case figures', () => {
  it('shows how many tests a question has and its highest score, and warns when it has none', async () => {
    getQuestions.mockResolvedValue([
      { ...question(21, 1, 'Deret Fibonacci'), figures: { count: 3, hidden: 1, maxScore: 12 } },
      { ...question(22, 2, 'Urutkan Data'), figures: { count: 0, hidden: 0, maxScore: 0 } },
      question(23, 3, 'Hitung Kata'),
    ])
    render(<App />)

    const first = within(await screen.findByRole('row', { name: /Deret Fibonacci/ }))
    expect(first.getByText('3 test, nilai maks 12')).toBeInTheDocument()
    expect(first.getByText('1 tersembunyi')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Urutkan Data/ })).getByText('Belum ada test case')).toBeInTheDocument()
    // Without figures (an older server, or a student's list) the cell is only the link.
    const third = within(screen.getByRole('row', { name: /Hitung Kata/ }))
    expect(third.queryByText(/nilai maks/)).not.toBeInTheDocument()
    expect(third.getByRole('link', { name: 'Kelola test case soal 3' })).toBeInTheDocument()
  })
})

describe('questions tab', () => {
  it('lists the questions in order with their languages and code rules', async () => {
    render(<App />)

    const rows = within(await openTable()).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(3)
    expect(within(rows[0]).getByRole('rowheader')).toHaveTextContent('1')
    expect(within(rows[0]).getByText('Deret Fibonacci')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Tidak ada')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Ada')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Python 3, JavaScript (Node.js)')).toBeInTheDocument()
    // Rules read Python syntax only, so a question that also takes JavaScript has none that apply.
    expect(within(rows[2]).getByText('Tidak berlaku')).toBeInTheDocument()
    expect(screen.getByText(/^3 soal\./)).toBeInTheDocument()
  })

  it('links each question to its own test cases', async () => {
    render(<App />)
    await openTable()

    expect(screen.getByRole('link', { name: 'Kelola test case soal 2' })).toHaveAttribute(
      'href',
      '/lecturer/assignments/7/testcases?question=22',
    )
  })

  it('deletes a question only after the dialog is confirmed, then reloads the list', async () => {
    deleteQuestion.mockResolvedValue(undefined)
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Hapus soal 2' }))
    const dialog = await screen.findByRole('dialog', { name: 'Konfirmasi penghapusan soal 2: Urutkan Data' })
    expect(dialog).toHaveTextContent('submission lamanya tetap tersimpan')
    expect(deleteQuestion).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hapus' }))

    expect(await screen.findByText('Soal berhasil dihapus.')).toBeInTheDocument()
    expect(deleteQuestion).toHaveBeenCalledWith('22')
    await waitFor(() => expect(getQuestions.mock.calls.length).toBeGreaterThan(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('offers no delete for the only question and says why', async () => {
    getQuestions.mockResolvedValue([questions[0]])
    render(<App />)
    const table = await openTable()

    expect(screen.queryByRole('button', { name: /Hapus soal/ })).not.toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'Ubah soal 1' })).toBeInTheDocument()
    expect(within(table).getByText('Soal terakhir')).toBeInTheDocument()
    expect(screen.getByText(/minimal satu soal/)).toBeInTheDocument()
  })

  it('keeps the question when the delete dialog is dismissed', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Hapus soal 1' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Batal' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(deleteQuestion).not.toHaveBeenCalled()
  })

  it('shows the server message when a delete fails and closes the dialog', async () => {
    deleteQuestion.mockRejectedValue(new Error('Soal tidak ditemukan.'))
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Hapus soal 3' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hapus' }))

    expect(await screen.findByText('Soal tidak ditemukan.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(await openTable()).getAllByRole('row')).toHaveLength(4)
  })

  describe('suggested limits', () => {
    const value = (label) => screen.getByLabelText(label).value
    const openCreate = async () => {
      render(<App />)
      await openTable()
      fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    }

    it('starts a new question from the Python values, all six filled in', async () => {
      await openCreate()

      expect(value('Batas waktu CPU (ms)')).toBe('1000')
      expect(value('Batas memori (MB)')).toBe('128')
      expect(value('Jumlah proses maksimum')).toBe('8')
      expect(value('Waktu maksimum (detik)')).toBe('5')
      expect(value('Output maksimum (byte)')).toBe('65536')
      expect(value('Ukuran tmpfs (MB)')).toBe('32')
      expect(screen.getByRole('button', { name: 'Isi nilai usulan Python' })).toBeInTheDocument()
    })

    it('moves untouched limits to the Node.js values when Node.js is added, and back', async () => {
      await openCreate()

      fireEvent.click(screen.getByRole('checkbox', { name: /JavaScript/ }))
      expect(value('Batas memori (MB)')).toBe('256')
      expect(value('Jumlah proses maksimum')).toBe('16')
      expect(value('Batas waktu CPU (ms)')).toBe('2000')
      expect(screen.getByRole('button', { name: 'Isi nilai usulan Node.js' })).toBeInTheDocument()

      fireEvent.click(screen.getByRole('checkbox', { name: /JavaScript/ }))
      expect(value('Batas memori (MB)')).toBe('128')
    })

    it('leaves limits the lecturer has changed alone', async () => {
      await openCreate()
      fireEvent.change(screen.getByLabelText('Batas waktu CPU (ms)'), { target: { value: '1500' } })

      fireEvent.click(screen.getByRole('checkbox', { name: /JavaScript/ }))

      expect(value('Batas waktu CPU (ms)')).toBe('1500')
      expect(value('Batas memori (MB)')).toBe('128')
    })

    it('applies the preset on request, also over changed values', async () => {
      await openCreate()
      fireEvent.change(screen.getByLabelText('Batas memori (MB)'), { target: { value: '512' } })

      fireEvent.click(screen.getByRole('button', { name: 'Isi nilai usulan Python' }))

      expect(value('Batas memori (MB)')).toBe('128')
    })

    it('never changes the limits of an existing question when a language is added', async () => {
      render(<App />)
      await openTable()
      fireEvent.click(screen.getByRole('button', { name: 'Ubah soal 1' }))
      await screen.findByRole('button', { name: 'Simpan soal' })
      expect(value('Batas memori (MB)')).toBe('128')

      fireEvent.click(screen.getByRole('checkbox', { name: /JavaScript/ }))

      expect(value('Batas memori (MB)')).toBe('128')
      expect(value('Jumlah proses maksimum')).toBe('8')
    })
  })

  it('creates a question with numeric limits and closes the form', async () => {
    createQuestion.mockResolvedValue(question(24, 4, 'Soal baru'))
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fillCreateForm()
    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))

    expect(await screen.findByText('Soal berhasil ditambahkan.')).toBeInTheDocument()
    expect(createQuestion).toHaveBeenCalledWith(
      '7',
      {
        title: 'Soal baru',
        description: 'Hitung jumlahnya.',
        languages: ['python'],
        code_rules: { constructs: [], names: [] },
      },
      { cpu_time_ms: 2000, memory_mb: 128, max_processes: 8, timeout_s: 5, max_output_bytes: 65536, tmpfs_size_mb: 32 },
    )
    expect(screen.queryByRole('heading', { name: 'Tambah soal' })).not.toBeInTheDocument()
  })

  it('refuses to save without a title or description, and says so', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fillCreateForm({ title: '   ' })
    fireEvent.submit(screen.getByRole('dialog', { name: 'Tambah soal' }).querySelector('form'))

    expect(await screen.findByText('Judul dan deskripsi soal wajib diisi.')).toBeInTheDocument()
    expect(createQuestion).not.toHaveBeenCalled()
  })

  it('refuses limits where tmpfs plus 16 MB exceeds the memory', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fillCreateForm()
    fireEvent.change(screen.getByLabelText('Ukuran tmpfs (MB)'), { target: { value: '120' } })
    fireEvent.submit(screen.getByRole('dialog', { name: 'Tambah soal' }).querySelector('form'))

    expect(await screen.findByText('Ukuran tmpfs ditambah 16 MB tidak boleh melebihi batas memori.')).toBeInTheDocument()
    expect(createQuestion).not.toHaveBeenCalled()
  })

  it('hides the code rules of a question that also takes JavaScript and saves it without them', async () => {
    createQuestion.mockResolvedValue(question(23, 3, 'Soal baru'))
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fillCreateForm()
    fireEvent.change(screen.getByLabelText('Library atau fungsi yang dilarang'), { target: { value: 'sorted' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /JavaScript/ }))
    expect(screen.queryByLabelText('Library atau fungsi yang dilarang')).not.toBeInTheDocument()
    fireEvent.submit(screen.getByRole('dialog', { name: 'Tambah soal' }).querySelector('form'))

    await waitFor(() => expect(createQuestion).toHaveBeenCalled())
    expect(createQuestion.mock.calls[0][1].code_rules).toEqual({ constructs: [], names: [] })
  })

  it('refuses a question with no language checked', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fillCreateForm()
    fireEvent.click(screen.getByRole('checkbox', { name: /Python/ }))
    fireEvent.submit(screen.getByRole('dialog', { name: 'Tambah soal' }).querySelector('form'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pilih minimal satu bahasa untuk soal ini.')
    expect(createQuestion).not.toHaveBeenCalled()
  })

  it('edits a question: reads its limits first, then saves the question and the limits', async () => {
    updateQuestion.mockResolvedValue(question(22, 2, 'Urutkan Data v2'))
    updateQuestionResourceLimit.mockResolvedValue(limits)
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Ubah soal 2' }))
    expect(screen.getByRole('button', { name: 'Memuat batas...' })).toBeDisabled()
    const save = await screen.findByRole('button', { name: 'Simpan soal' })
    expect(getQuestionResourceLimit).toHaveBeenCalledWith('22')
    expect(screen.getByLabelText('Batas memori (MB)')).toHaveValue(128)
    expect(screen.getByLabelText('Judul')).toHaveValue('Urutkan Data')

    fireEvent.change(screen.getByLabelText('Judul'), { target: { value: 'Urutkan Data v2' } })
    fireEvent.change(screen.getByLabelText('Batas waktu CPU (ms)'), { target: { value: '3000' } })
    fireEvent.click(save)

    expect(await screen.findByText('Soal berhasil diperbarui.')).toBeInTheDocument()
    expect(updateQuestion).toHaveBeenCalledWith('22', expect.objectContaining({
      title: 'Urutkan Data v2',
      languages: ['python'],
      code_rules: { constructs: ['for'], names: ['sorted'] },
    }))
    expect(updateQuestionResourceLimit).toHaveBeenCalledWith('22', { ...limits, cpu_time_ms: 3000 })
    expect(createQuestion).not.toHaveBeenCalled()
  })

  it('reports it when the limits of a question cannot be read', async () => {
    getQuestionResourceLimit.mockRejectedValue(new Error('Batas tidak ditemukan.'))
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Ubah soal 1' }))

    expect(await screen.findByText(/Gagal memuat batas sumber daya: Batas tidak ditemukan\./)).toBeInTheDocument()
  })

  it('shows the server message when saving fails, and keeps the form open', async () => {
    updateQuestion.mockRejectedValue(new Error('Data soal tidak valid.'))
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Ubah soal 1' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Simpan soal' }))

    expect(await screen.findByText('Data soal tidak valid.')).toBeInTheDocument()
    expect(updateQuestionResourceLimit).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Ubah soal' })).toBeInTheDocument()
  })

  it('closes the form on Batal without saving', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    expect(screen.getByRole('heading', { name: 'Tambah soal' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))

    expect(screen.queryByRole('heading', { name: 'Tambah soal' })).not.toBeInTheDocument()
    expect(createQuestion).not.toHaveBeenCalled()
  })
})

describe('question drawer', () => {
  it('opens as a dialog with the title field focused, and Escape closes it when nothing was typed', async () => {
    render(<App />)
    await openTable()

    const edit = screen.getByRole('button', { name: 'Ubah soal 1' })
    fireEvent.click(edit)
    const dialog = await screen.findByRole('dialog', { name: 'Ubah soal' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    await waitFor(() => expect(within(dialog).getByLabelText('Judul')).toHaveFocus())

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(edit).toHaveFocus()
  })

  it('puts the focus back on "Tambah soal" after closing a new question', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Batal' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Tambah soal' })).toHaveFocus())
  })

  it('asks before Escape throws away what was typed, and Batal does not ask', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fireEvent.change(await screen.findByLabelText('Judul'), { target: { value: 'Setengah jadi' } })
    fireEvent.keyDown(window, { key: 'Escape' })

    const dialog = screen.getByRole('dialog', { name: 'Tambah soal' })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('belum disimpan')
    expect(within(dialog).getByLabelText('Judul')).toHaveValue('Setengah jadi')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lanjut mengedit' }))
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText('Judul')).toHaveValue('Setengah jadi')

    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Buang perubahan' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(createQuestion).not.toHaveBeenCalled()
  })

  it('puts the cursor back in the field it was in when the user chooses to keep editing', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    const dialog = await screen.findByRole('dialog', { name: 'Tambah soal' })
    const description = within(dialog).getByLabelText('Deskripsi')
    description.focus()
    fireEvent.change(description, { target: { value: 'Setengah jadi' } })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(within(dialog).getByRole('button', { name: 'Lanjut mengedit' })).toHaveFocus()

    // A second Escape while the question is open must not forget where the user was.
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lanjut mengedit' }))
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
    expect(description).toHaveFocus()
  })

  it('falls back to the title field when the question was asked from the close button', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    const dialog = await screen.findByRole('dialog', { name: 'Tambah soal' })
    fireEvent.change(within(dialog).getByLabelText('Judul'), { target: { value: 'Setengah jadi' } })
    const close = within(dialog).getByRole('button', { name: 'Tutup' })
    close.focus()
    fireEvent.click(close)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lanjut mengedit' }))

    expect(within(dialog).getByLabelText('Judul')).toHaveFocus()
  })

  it('is not dismissed by a click on the scrim, so a stray click keeps what was typed', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    const dialog = await screen.findByRole('dialog', { name: 'Tambah soal' })
    fireEvent.click(dialog)

    expect(screen.getByRole('dialog', { name: 'Tambah soal' })).toBeInTheDocument()
  })

  it('shows a refusal inside the drawer, where the person is looking', async () => {
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Tambah soal' }))
    fillCreateForm({ title: '   ' })
    const dialog = screen.getByRole('dialog', { name: 'Tambah soal' })
    fireEvent.submit(dialog.querySelector('form'))

    expect(await within(dialog).findByText('Judul dan deskripsi soal wajib diisi.')).toBeInTheDocument()
    expect(screen.getAllByText('Judul dan deskripsi soal wajib diisi.')).toHaveLength(1)
  })
})

describe('YAML of the questions of an assignment', () => {
  function chooseFile(content, name = 'soal.yaml') {
    const file = new File([content], name, { type: 'application/yaml' })
    Object.defineProperty(file, 'text', { value: async () => content })
    fireEvent.change(screen.getByLabelText('Berkas YAML (maksimal 1 MiB)'), { target: { files: [file] } })
  }

  async function openImport() {
    await openTable()
    fireEvent.click(screen.getByRole('button', { name: 'Impor soal' }))
    return screen.findByRole('dialog')
  }

  it('puts "Impor soal" next to "Tambah soal"', async () => {
    render(<App />)
    await openTable()
    const names = screen.getAllByRole('button').map((button) => button.textContent)
    expect(names.indexOf('Impor soal')).toBeGreaterThan(-1)
    expect(names.indexOf('Tambah soal')).toBe(names.indexOf('Impor soal') + 1)
  })

  it('imports a file, says what it did per question and reloads the questions', async () => {
    importAssignmentYaml.mockResolvedValue({
      questionsCreated: 1,
      questionsUpdated: 2,
      questions: [
        { question: 'A', action: 'created', testCasesCreated: 3, testCasesUpdated: 0 },
        { question: 'B', action: 'updated', testCasesCreated: 1, testCasesUpdated: 2 },
        { question: 'C', action: 'updated', testCasesCreated: 0, testCasesUpdated: 0 },
        { question: 'D', action: 'unchanged', testCasesCreated: 0, testCasesUpdated: 0 },
      ],
    })
    render(<App />)
    await openImport()
    const loads = getQuestions.mock.calls.length

    expect(screen.getByRole('button', { name: 'Impor' })).toBeDisabled()
    chooseFile('schema_version: 3\n')
    fireEvent.click(screen.getByRole('button', { name: 'Impor' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Impor YAML selesai: 1 soal dibuat, 2 diperbarui, 1 tidak berubah. Test case: 4 dibuat, 2 diperbarui.',
    )
    expect(importAssignmentYaml).toHaveBeenCalledWith('7', 'schema_version: 3\n')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(getQuestions.mock.calls.length).toBeGreaterThan(loads)
  })

  it('keeps the dialog open and shows the message when the server refuses the file', async () => {
    importAssignmentYaml.mockRejectedValue(new Error('questions[1] ("B"): soal baru wajib punya resource_limit.'))
    render(<App />)
    await openImport()
    const loads = getQuestions.mock.calls.length

    chooseFile('schema_version: 3\n')
    fireEvent.click(screen.getByRole('button', { name: 'Impor' }))

    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('questions[1] ("B")')
    expect(screen.getByRole('button', { name: 'Impor' })).toBeEnabled()
    expect(getQuestions.mock.calls.length).toBe(loads)
  })

  it('refuses a file over 1 MiB without asking the server', async () => {
    render(<App />)
    await openImport()

    fireEvent.change(screen.getByLabelText('Berkas YAML (maksimal 1 MiB)'), {
      target: { files: [new File([new Uint8Array(1024 * 1024 + 1)], 'besar.yaml')] },
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Berkas YAML maksimal 1 MiB.')
    expect(screen.getByRole('button', { name: 'Impor' })).toBeDisabled()
    expect(importAssignmentYaml).not.toHaveBeenCalled()
  })

  it('shows the example from the server once and offers it as a download', async () => {
    getQuestionImportTemplate.mockResolvedValue({ text: '# contoh\nschema_version: 3\n', filename: 'template-soal.yaml' })
    render(<App />)
    await openImport()
    expect(getQuestionImportTemplate).not.toHaveBeenCalled()

    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByText('Lihat isi contoh'))
    expect(await dialog.findByText(/schema_version: 3/)).toBeInTheDocument()

    const createObjectURL = vi.fn(() => 'blob:template')
    const MockURL = class extends URL {}
    MockURL.createObjectURL = createObjectURL
    MockURL.revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', MockURL)
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(dialog.getByRole('button', { name: 'Unduh contoh berkas' }))

    await waitFor(() => expect(anchorClick).toHaveBeenCalledOnce())
    expect(getQuestionImportTemplate).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
    anchorClick.mockRestore()
  })

  it('says when the example cannot be loaded', async () => {
    getQuestionImportTemplate.mockRejectedValue(new Error('Gagal memuat contoh berkas (500).'))
    render(<App />)
    await openImport()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Unduh contoh berkas' }))

    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      'Gagal memuat contoh berkas (500).',
    )
  })

  it('downloads the YAML of the whole assignment', async () => {
    exportAssignmentYaml.mockResolvedValue({ blob: new Blob(['x']), filename: 'questions-assignment-7.yaml' })
    render(<App />)
    await openTable()

    const createObjectURL = vi.fn(() => 'blob:yaml-export')
    const revokeObjectURL = vi.fn()
    const MockURL = class extends URL {}
    MockURL.createObjectURL = createObjectURL
    MockURL.revokeObjectURL = revokeObjectURL
    vi.stubGlobal('URL', MockURL)
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Ekspor YAML' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Soal berhasil diekspor sebagai YAML.')
    expect(exportAssignmentYaml).toHaveBeenCalledWith('7')
    expect(anchorClick).toHaveBeenCalledOnce()
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:yaml-export'))
    vi.unstubAllGlobals()
    anchorClick.mockRestore()
  })

  it('shows a failed export as an error', async () => {
    exportAssignmentYaml.mockRejectedValue(new Error('Gagal mengekspor YAML (500).'))
    render(<App />)
    await openTable()

    fireEvent.click(screen.getByRole('button', { name: 'Ekspor YAML' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Gagal mengekspor YAML (500).')
  })
})
