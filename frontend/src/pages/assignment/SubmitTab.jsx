import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { MAX_FILE_SIZE, submitSubmission } from '../../api/submissions.js'
import { languagesOf } from '../../api/languages.js'
import SubmissionStatus from '../../components/SubmissionStatus.jsx'
import { useAuth } from '../../context/useAuth.js'
import { draftKey, readDraft, saveDraft } from '../../drafts.js'

// CodeMirror is the largest part of the bundle; it loads only when this view is opened.
const CodeEditor = lazy(() => import('../../components/CodeEditor.jsx'))

// Size in bytes as the server counts it: the UTF-8 encoding of the text.
function utf8Size(text) {
  return new TextEncoder().encode(text).length
}

function checkCode(code, language) {
  if (!code.trim()) {
    return `Tulis kode ${language.label} sebelum mengirim.`
  }
  if (utf8Size(code) > MAX_FILE_SIZE) {
    return 'Ukuran kode maksimal 256 KB.'
  }
  return ''
}

function checkFile(file, language) {
  if (!file) {
    return `Pilih berkas ${language.label} sebelum mengirim.`
  }
  if (!file.name.toLowerCase().endsWith(language.extension)) {
    return `Pilih berkas dengan ekstensi ${language.extension}.`
  }
  if (file.size > MAX_FILE_SIZE) {
    return 'Ukuran berkas maksimal 256 KB.'
  }
  return ''
}

// Seconds left until a rate-limited student may send again (FR-14), counted down once a second from the
// Retry-After the server sent.
function useCountdown() {
  const [secondsLeft, setSecondsLeft] = useState(0)
  useEffect(() => {
    if (secondsLeft <= 0) {
      return undefined
    }
    const timer = window.setTimeout(() => setSecondsLeft((seconds) => seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [secondsLeft])
  return [secondsLeft, setSecondsLeft]
}

// What the confirmation under the form says. It starts as "queued" and must not stay so once the badge below
// has moved on, so a status that is no longer QUEUED replaces it; a late mark is kept.
const sentByStatus = {
  RUNNING: 'Kode terkirim dan sedang dinilai.',
  COMPLETED: 'Penilaian selesai. Hasilnya ada di Submission saya.',
  FAILED: 'Penilaian tidak dapat diselesaikan karena gangguan sistem, bukan karena kode Anda.',
  CANCELLED: 'Submission dibatalkan.',
}

function sentText(message, liveStatus) {
  const text = sentByStatus[liveStatus]
  if (!text) {
    return message.text
  }
  return message.isLate && liveStatus !== 'CANCELLED' ? `${text} Ditandai terlambat.` : text
}

// Typed code is kept as a draft in this browser, so it survives a change of tab, a reload and an expired
// sign-in. It is written shortly after the last keystroke, and once more when the form goes away.
const DRAFT_DELAY_MS = 400

function useDraft(key) {
  const [state, setState] = useState(() => ({ key, code: key ? readDraft(key) : '' }))
  const pending = useRef(null)
  const timer = useRef(0)

  function flush() {
    window.clearTimeout(timer.current)
    if (pending.current) {
      saveDraft(pending.current.key, pending.current.code)
      pending.current = null
    }
  }

  // Another question or language is another draft. Setting state while rendering is the way React
  // supports for state that follows a prop.
  if (state.key !== key) {
    setState({ key, code: key ? readDraft(key) : '' })
  }

  // Leaving a draft, for another question or for another page, writes what is still waiting.
  useEffect(() => flush, [key])

  function setCode(code) {
    // The editor reports the text it was given as a change too; that is not something to save.
    if (!key || (state.key === key && state.code === code)) {
      return
    }
    pending.current = { key, code }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, DRAFT_DELAY_MS)
    setState({ key, code })
  }

  return [state.key === key ? state.code : '', setCode]
}

// Send code for one question of the assignment, typed in the editor or chosen as a file of the language
// the student picks from the question's languages (a question with one language fixes it). Both reach the
// API as a file upload (FR-04), so the server applies the same size, deadline and rate-limit checks. The
// question comes from the address (?question=), so a link from a problem opens it.
function SubmitTab() {
  const { assignment, questions, windowState } = useOutletContext()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const question = questions.find((entry) => String(entry.id) === searchParams.get('question'))
    ?? questions[0]
  const choices = question ? languagesOf(question.languages) : []
  const [picked, setPicked] = useState(null)
  const language = choices.find((entry) => entry.value === picked) ?? choices[0]
  const [code, setCode] = useDraft(
    question && language ? draftKey(user.id, assignment.id, question.id, language.value) : null,
  )
  const fileInputId = useId()
  const [source, setSource] = useState('editor')
  const [file, setFile] = useState(null)
  const [message, setMessage] = useState(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submissionId, setSubmissionId] = useState(null)
  const [liveStatus, setLiveStatus] = useState(null)
  const [secondsLeft, setSecondsLeft] = useCountdown()

  if (windowState === 'closed') {
    return (
      <p className="mt-6 rounded-lg border border-line bg-surface p-4 text-ink">
        Pengumpulan untuk assignment ini sudah ditutup.
      </p>
    )
  }
  if (!question) {
    return (
      <p className="mt-6 rounded-lg border border-line bg-surface p-4 text-ink">
        Assignment ini belum punya soal. Hubungi dosen.
      </p>
    )
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const problem = source === 'editor' ? checkCode(code, language) : checkFile(file, language)
    if (problem) {
      setMessage({ type: 'failure', text: problem })
      return
    }

    const upload = source === 'editor'
      ? new File([code], language.editorFilename, { type: language.mime })
      : file
    setIsSubmitting(true)
    setMessage(null)
    setLiveStatus(null)
    try {
      const submission = await submitSubmission(assignment.id, question.id, language.value, upload)
      setSubmissionId(submission.id)
      setMessage({
        type: 'success',
        isLate: submission.isLate,
        text: submission.isLate
          ? 'Kode terkirim dan ditandai terlambat.'
          : 'Kode terkirim dan sedang diantrekan untuk dinilai.',
      })
    } catch (error) {
      if (error.retryAfter) {
        setSecondsLeft(error.retryAfter)
      }
      setMessage({ type: 'failure', text: error.message })
    } finally {
      setIsSubmitting(false)
    }
  }

  const waiting = secondsLeft > 0
  let buttonLabel = 'Kirim'
  if (isSubmitting) {
    buttonLabel = 'Mengirim...'
  } else if (waiting) {
    buttonLabel = `Kirim lagi dalam ${secondsLeft} detik`
  }

  return (
    <form className="mt-6 space-y-5" noValidate onSubmit={handleSubmit}>
      {windowState === 'late' && (
        <p className="rounded-md border border-attention/50 bg-attention-tint p-3 text-sm text-attention">
          Deadline sudah lewat. Kode yang dikirim sekarang tetap dinilai, tetapi ditandai terlambat.
        </p>
      )}
      {questions.length > 1 && (
        <div>
          <label className="mb-1 block font-medium" htmlFor="submit-question">Soal</label>
          <select
            className="w-full max-w-md rounded-md border border-line-strong bg-surface p-2"
            id="submit-question"
            onChange={(event) => {
              setSearchParams({ question: event.target.value }, { replace: true })
              setPicked(null)
              setFile(null)
              setMessage(null)
            }}
            value={question.id}
          >
            {questions.map((entry) => (
              <option key={entry.id} value={entry.id}>
                Soal {entry.position}: {entry.title}
              </option>
            ))}
          </select>
        </div>
      )}
      {choices.length > 1 ? (
        <div>
          <label className="mb-1 block font-medium" htmlFor="submit-language">
            Bahasa pemrograman
          </label>
          <select
            className="w-full max-w-md rounded-md border border-line-strong bg-surface p-2"
            id="submit-language"
            onChange={(event) => {
              setPicked(event.target.value)
              setFile(null)
              setMessage(null)
            }}
            value={language.value}
          >
            {choices.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label} ({entry.extension})
              </option>
            ))}
          </select>
          <p className="mt-1 text-sm text-muted">{language.description}</p>
        </div>
      ) : (
        <p>
          <span className="font-medium">Bahasa: </span>
          {language.description}
          <span className="text-muted"> (ditetapkan dosen)</span>
        </p>
      )}

      <fieldset>
        <legend className="mb-1 font-medium">Sumber kode</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex min-h-11 items-center gap-2">
            <input
              checked={source === 'editor'}
              name="source"
              onChange={() => setSource('editor')}
              type="radio"
              value="editor"
            />
            Tulis di editor
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input
              checked={source === 'file'}
              name="source"
              onChange={() => setSource('file')}
              type="radio"
              value="file"
            />
            Unggah berkas {language.extension}
          </label>
        </div>
      </fieldset>

      {source === 'editor' ? (
        <Suspense fallback={<p className="text-muted">Memuat editor...</p>}>
          <CodeEditor
            key={language.value}
            label={`Kode ${language.label}`}
            language={language.value}
            onChange={setCode}
            value={code}
          />
          <p className="-mt-3 text-sm text-muted">
            Kode yang Anda ketik tersimpan otomatis di peramban ini dan dihapus saat Anda keluar.
          </p>
        </Suspense>
      ) : (
        <div>
          <label className="mb-1 block font-medium" htmlFor={fileInputId}>
            Berkas kode {language.label}
          </label>
          <input
            accept={language.extension}
            className="block w-full min-w-0 rounded-md border border-line-strong bg-surface p-2"
            id={fileInputId}
            key={`${question.id}-${language.value}`}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null)
              setMessage(null)
            }}
            type="file"
          />
          <p className="mt-1 text-sm text-muted">
            Berkas {language.extension}, maksimal 256 KB.
          </p>
        </div>
      )}

      {message && (
        <p
          className={message.type === 'success' ? 'text-sm text-link' : 'text-sm text-danger'}
          role={message.type === 'success' ? 'status' : 'alert'}
        >
          {message.type === 'success' ? sentText(message, liveStatus) : message.text}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          disabled={isSubmitting || waiting}
          type="submit"
        >
          {buttonLabel}
        </button>
        <Link className="text-link hover:underline" to="../submissions">
          Lihat submission saya
        </Link>
      </div>

      {submissionId && <SubmissionStatus key={submissionId} onStatusChange={setLiveStatus} submissionId={submissionId} />}
    </form>
  )
}

export default SubmitTab
