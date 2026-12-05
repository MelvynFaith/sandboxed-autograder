import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAssignment } from './assignments.js'
import { createLecturerAssignment, updateLecturerAssignment } from './lecturerAssignments.js'
import { getQuestions, updateQuestion } from './questions.js'
import { getSubmissionHistory } from './submissionHistory.js'
import { submitSubmission } from './submissions.js'

// The mock (VITE_USE_MOCK=true) makes the same checks as the API with the same messages, and keeps what
// the lecturer and the student change for the rest of the session.

async function refusalOf(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected the mock to refuse the submission')
}

// assignment-3 (Hitung Kata JavaScript) is question 4; its deadlines are 26 and 27 October 2026 (WIB).
const JAVASCRIPT_QUESTION = 4
const JAVASCRIPT_ASSIGNMENT = 'assignment-3'

beforeEach(async () => {
  vi.stubEnv('VITE_USE_MOCK', 'true')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-26T12:00:00+07:00'))
  await updateQuestion(JAVASCRIPT_QUESTION, { languages: ['python', 'javascript'] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('mock submissions', () => {
  it('asks for a language when the question allows several', async () => {
    const error = await refusalOf(
      submitSubmission(JAVASCRIPT_ASSIGNMENT, JAVASCRIPT_QUESTION, undefined, new File(['x'], 'a.js')),
    )
    expect(error.message).toBe('Pilih bahasa pemrograman untuk berkas ini.')
  })

  it('refuses a language the question does not allow', async () => {
    const error = await refusalOf(
      submitSubmission(JAVASCRIPT_ASSIGNMENT, JAVASCRIPT_QUESTION, 'typescript', new File(['x'], 'a.ts')),
    )
    expect(error.message).toBe('Bahasa itu tidak dipakai untuk soal ini; pilih salah satu bahasa soal.')
  })

  it('names the extension of the chosen language when the file has another one', async () => {
    const error = await refusalOf(
      submitSubmission(JAVASCRIPT_ASSIGNMENT, JAVASCRIPT_QUESTION, 'javascript', new File(['x'], 'a.py')),
    )
    expect(error.message).toBe('Berkas submission harus memiliki ekstensi .js untuk assignment ini.')
  })

  it('accepts a file in the chosen language, ignoring the case of its extension, and lists it first', async () => {
    const accepted = await submitSubmission(
      JAVASCRIPT_ASSIGNMENT,
      JAVASCRIPT_QUESTION,
      'javascript',
      new File(['console.log(1)'], 'Solution.JS'),
    )
    expect(accepted).toMatchObject({ status: 'QUEUED', isLate: false })

    const history = await getSubmissionHistory({ assignmentId: JAVASCRIPT_ASSIGNMENT })
    expect(history.items[0]).toMatchObject({
      id: accepted.id,
      assignmentTitle: 'Hitung Kata (JavaScript)',
      language: 'javascript',
      isLate: false,
    })
  })

  it('refuses after the late deadline and marks a submission between the two deadlines as late', async () => {
    vi.setSystemTime(new Date('2026-10-27T10:00:00+07:00'))
    const late = await submitSubmission(
      JAVASCRIPT_ASSIGNMENT,
      JAVASCRIPT_QUESTION,
      'javascript',
      new File(['console.log(1)'], 'a.js'),
    )
    expect(late.isLate).toBe(true)

    vi.setSystemTime(new Date('2026-10-28T10:00:00+07:00'))
    const error = await refusalOf(
      submitSubmission(JAVASCRIPT_ASSIGNMENT, JAVASCRIPT_QUESTION, 'javascript', new File(['x'], 'a.js')),
    )
    expect(error.message).toBe('Batas akhir pengumpulan sudah lewat.')
  })
})

describe('mock lecturer changes', () => {
  it('keeps a saved assignment for the next read', async () => {
    await updateLecturerAssignment('assignment-1', {
      kind: 'GRADED',
      title: 'Dasar Algoritma',
      description: 'Buat program Python untuk menyelesaikan soal algoritma dasar.',
      deadline_at: '2026-12-31T23:59:00+07:00',
      late_until_at: '2027-01-02T23:59:00+07:00',
    })
    const assignment = await getAssignment('assignment-1')
    expect(assignment.deadlineAt).toBe('2026-12-31T23:59:00+07:00')
    expect(assignment.lateUntilAt).toBe('2027-01-02T23:59:00+07:00')
  })

  it('creates an assignment with its first question, as the API does', async () => {
    const created = await createLecturerAssignment(
      'course-1',
      {
        kind: 'GRADED',
        title: 'Uji Coba',
        description: 'Deskripsi uji coba.',
        deadline_at: '2026-12-31T23:59:00+07:00',
        late_until_at: '2027-01-02T23:59:00+07:00',
        languages: ['python', 'typescript'],
        code_rules: { constructs: [], names: [] },
      },
      {},
    )

    expect(created.questionCount).toBe(1)
    const questions = await getQuestions(created.id)
    expect(questions).toHaveLength(1)
    expect(questions[0]).toMatchObject({ title: 'Uji Coba', languages: ['python', 'typescript'] })
  })
})
