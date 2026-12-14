import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  downloadRecapCsv,
  getAssignmentRecap,
  regradeAssignment,
  regradeSubmission,
} from '../api/gradeRecap.js'
import {
  dateFormatter,
  formatScore,
  statusLabels,
  statusStyles,
} from '../components/gradingLabels.js'
import FocusTrapDialog from '../components/FocusTrapDialog.jsx'
import ScoreMeter from '../components/ScoreMeter.jsx'
import EmptyState from '../components/ui/EmptyState.jsx'
import { Skeleton } from '../components/ui/Skeleton.jsx'
import { Table, TBody, Td, Th, THead, Tr } from '../components/ui/Table.jsx'
import { cx } from '../components/ui/cx.js'

const regradableStatuses = new Set(['COMPLETED', 'FAILED'])
const pendingStatuses = new Set(['QUEUED', 'RUNNING'])
const POLL_INTERVAL_MS = 2000
// The header row stays in view while the table scrolls; the first column stays while it scrolls sideways.
const headCell = 'sticky top-0 z-10 bg-surface px-4 py-2'

// The best graded submission of one question of a student, or null while none is graded.
function bestOf(row, questionId) {
  return row.questions.find((cell) => cell.questionId === questionId)?.bestSubmission ?? null
}

// How many of the assignment's questions already have a graded best submission. The total adds up only
// these (the API sums the questions that have one), so a student who answered one of three questions can
// show "3 / 3": the caption under the total says how many questions it covers.
function gradedQuestionCount(row, questions) {
  return questions.filter((column) => bestOf(row, column.id)?.totalScore != null).length
}

// The rows the lecturer usually looks for. They work on the page that was loaded: the API has no filter.
const rowFilters = [
  { value: 'all', label: 'Semua', test: () => true },
  { value: 'none', label: 'Belum mengumpulkan', test: (row) => !row.latestSubmission },
  {
    value: 'stale',
    label: 'Nilai usang',
    test: (row) => row.questions.some((cell) => cell.bestSubmission?.staleGrade),
  },
  {
    value: 'late',
    label: 'Terlambat',
    test: (row) =>
      Boolean(row.latestSubmission?.isLate) || row.questions.some((cell) => cell.bestSubmission?.isLate),
  },
]

function matchesSearch(row, query) {
  const needle = query.trim().toLowerCase()
  return !needle || row.name.toLowerCase().includes(needle) || row.email.toLowerCase().includes(needle)
}

function RowFilters({ counts, onChange, value }) {
  return (
    <div aria-label="Filter mahasiswa" className="flex flex-wrap gap-1.5" role="group">
      {rowFilters.map((filter) => (
        <button
          aria-pressed={value === filter.value}
          className={cx(
            'min-h-9 rounded-full border px-3 text-sm font-medium transition-colors',
            value === filter.value
              ? 'border-primary bg-primary text-on-primary'
              : 'border-line-strong text-muted hover:bg-raised hover:text-ink',
          )}
          key={filter.value}
          onClick={() => onChange(filter.value)}
          type="button"
        >
          {filter.label} <span className="tabular-nums opacity-80">{counts[filter.value]}</span>
        </button>
      ))}
    </div>
  )
}

// The newest submission of a student: when it came in and, once graded, its score. The status is
// spelled out only while it is not a finished grade (waiting, running, failed, cancelled).
function LatestSubmission({ graded, submission }) {
  if (!submission) {
    return <span className="text-muted">Belum mengumpulkan</span>
  }
  const showStatus = submission.status !== 'COMPLETED'
  return (
    <>
      {graded && submission.status === 'COMPLETED' && (
        <span className="block font-medium whitespace-nowrap tabular-nums">
          {formatScore(submission.totalScore, submission.maxScore)}
        </span>
      )}
      {showStatus && (
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusStyles[submission.status]}`}
        >
          {statusLabels[submission.status]}
        </span>
      )}
      <span className="block text-muted">
        <time dateTime={submission.submittedAt}>
          {dateFormatter.format(new Date(submission.submittedAt))}
        </time>
      </span>
      {submission.isLate && <span className="block text-xs text-attention">Terlambat</span>}
    </>
  )
}

// What the columns mean, for a lecturer who reads the table for the first time. The newest submission is
// not the best one, and the number after the slash is the sum of the weights of the test cases of the
// question (set on the Test case tab), not a fixed limit of 100.
function ReadingGuide({ graded }) {
  return (
    <details className="mt-3 rounded-md border border-line bg-surface px-4 py-2 text-sm">
      <summary className="min-h-6 cursor-pointer font-medium">Cara membaca tabel ini</summary>
      <dl className="mt-2 space-y-2 pb-1">
        <div>
          <dt className="font-medium">Submission terakhir</dt>
          <dd className="text-muted">
            Submission paling baru dari mahasiswa itu, apa pun nilainya, jadi bisa lebih rendah dari
            nilai terbaiknya. Kolom ini tidak dipakai untuk menghitung nilai total.
          </dd>
        </div>
        {graded && (
          <>
            <div>
              <dt className="font-medium">Kolom soal</dt>
              <dd className="text-muted">
                Nilai tertinggi dari semua submission mahasiswa pada soal itu (bila sama, yang lebih
                baru).
              </dd>
            </div>
            <div>
              <dt className="font-medium">Nilai total</dt>
              <dd className="text-muted">
                Jumlah nilai tertinggi pada tiap soal. Hanya soal yang sudah dinilai yang dijumlahkan.
              </dd>
            </div>
            <div>
              <dt className="font-medium">Angka setelah garis miring, misalnya / 100</dt>
              <dd className="text-muted">
                Jumlah bobot test case soal itu, bukan batas tetap 100. Bobot diatur di tab Test case.
                Nilai total menjumlahkan maksimum semua soal: dua soal yang masing-masing 100 menjadi / 200.
              </dd>
            </div>
          </>
        )}
      </dl>
    </details>
  )
}

function RegradeAllConfirmation({ isBusy, onConfirm, onDismiss, returnFocusRef }) {
  const titleId = 'regrade-all-confirmation-title'

  return (
    <FocusTrapDialog
      labelledBy={titleId}
      onDismiss={isBusy ? undefined : onDismiss}
      returnFocusRef={returnFocusRef}
    >
      <h2 className="text-lg font-semibold" id={titleId}>
        Konfirmasi penilaian ulang seluruh assignment
      </h2>
      <p className="text-sm text-attention">
        Nilai ulang semua submission yang sudah selesai pada assignment ini? Hasil lama akan
        diganti setelah penilaian ulang selesai.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          disabled={isBusy}
          onClick={onConfirm}
          type="button"
        >
          {isBusy ? 'Menjadwalkan...' : 'Ya, nilai ulang semua'}
        </button>
        <button
          className="rounded-md border border-line-strong bg-surface px-4 py-2 font-medium disabled:opacity-60"
          disabled={isBusy}
          onClick={onDismiss}
          data-dialog-initial-focus
          type="button"
        >
          Batal
        </button>
      </div>
    </FocusTrapDialog>
  )
}

// One question's cell for a student: the score of the best graded submission to it, with its
// report, code and regrade actions.
function QuestionCell({ busyRegradeId, graded, name, onRegrade, submission }) {
  if (!graded) {
    return <span className="text-muted">Tidak dinilai</span>
  }
  if (!submission) {
    return <span className="text-muted">Belum dinilai</span>
  }
  return (
    <>
      <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
        {formatScore(submission.totalScore, submission.maxScore)}
        <ScoreMeter max={submission.maxScore} total={submission.totalScore} />
      </span>
      <span className="mt-1 flex flex-wrap gap-2">
        {submission.isLate && (
          <span className="rounded-md bg-attention-tint px-2 py-0.5 text-xs font-medium text-attention">
            Terlambat
          </span>
        )}
        {submission.staleGrade && (
          <span className="rounded-md bg-danger-tint px-2 py-0.5 text-xs font-medium text-danger">
            Nilai usang
          </span>
        )}
      </span>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link
          aria-label={`Laporan ${name}`}
          className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
          to={`/submissions/${encodeURIComponent(submission.id)}/report`}
        >
          Laporan
        </Link>
        <Link
          aria-label={`Kode ${name}`}
          className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
          to={`/submissions/${encodeURIComponent(submission.id)}/code`}
        >
          Kode
        </Link>
        {regradableStatuses.has(submission.status) && (
          <button
            aria-label={`Nilai ulang ${name}`}
            className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised disabled:opacity-60"
            disabled={busyRegradeId === submission.id}
            onClick={() => onRegrade(submission, name)}
            type="button"
          >
            {busyRegradeId === submission.id ? 'Menjadwalkan...' : 'Nilai ulang'}
          </button>
        )}
      </div>
    </>
  )
}

function RecapPage() {
  const { assignmentId } = useParams()
  const [recap, setRecap] = useState(null)
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState(null)
  const [isDownloading, setIsDownloading] = useState(false)
  const [isConfirmingAll, setIsConfirmingAll] = useState(false)
  const [busyRegradeId, setBusyRegradeId] = useState(null)
  const [isRegradingAll, setIsRegradingAll] = useState(false)
  const [regradePollingScope, setRegradePollingScope] = useState(null)
  const [loadedKey, setLoadedKey] = useState(null)
  const [rowFilter, setRowFilter] = useState('all')
  const [search, setSearch] = useState('')
  const regradeAllTrigger = useRef(null)
  const awaitingRegradeRefresh = useRef(null)
  const pollingScope = `${assignmentId}:${page}`
  const isPollingRegrades = regradePollingScope === pollingScope
  const loadKey = `${assignmentId}:${page}:${reloadKey}`
  const rows = recap?.items ?? []
  const questions = recap?.questions ?? []
  // Practice and pre-test assignments list their submissions without scores (FR-21).
  const graded = (recap?.kind ?? 'GRADED') === 'GRADED'
  const submittedCount = rows.filter((row) => row.latestSubmission).length
  const staleCount = rows.filter((row) =>
    row.questions.some((cell) => cell.bestSubmission?.staleGrade),
  ).length
  const filterCounts = Object.fromEntries(
    rowFilters.map((filter) => [filter.value, rows.filter(filter.test).length]),
  )
  const activeFilter = rowFilters.find((filter) => filter.value === rowFilter)
  const visibleRows = rows.filter((row) => activeFilter.test(row) && matchesSearch(row, search))
  const isNarrowed = rowFilter !== 'all' || search.trim() !== ''

  useEffect(() => {
    let isCurrent = true

    async function loadRecap() {
      setIsLoading(true)
      setLoadError('')
      try {
        const result = await getAssignmentRecap(assignmentId, { page, pageSize: 50 })
        if (isCurrent) {
          setRecap(result)
          setLoadedKey(loadKey)
        }
      } catch (error) {
        if (isCurrent) {
          setRecap(null)
          setLoadError(error.message)
        }
      } finally {
        if (isCurrent) {
          setIsLoading(false)
        }
      }
    }

    loadRecap()
    return () => {
      isCurrent = false
    }
  }, [assignmentId, loadKey, page, reloadKey])

  useEffect(() => {
    if (!isPollingRegrades || loadedKey !== loadKey || !recap) return undefined

    const hasPendingGrades = recap.items.some(
      (row) =>
        pendingStatuses.has(row.latestSubmission?.status) ||
        row.questions.some((cell) => pendingStatuses.has(cell.bestSubmission?.status)),
    )
    const mustRefreshAfterRegrade = awaitingRegradeRefresh.current === pollingScope
    if (!hasPendingGrades && !mustRefreshAfterRegrade) return undefined

    if (mustRefreshAfterRegrade) awaitingRegradeRefresh.current = null
    const timer = window.setTimeout(
      () => setReloadKey((current) => current + 1),
      POLL_INTERVAL_MS,
    )
    return () => window.clearTimeout(timer)
  }, [isPollingRegrades, loadKey, loadedKey, pollingScope, recap])

  async function downloadCsv() {
    setIsDownloading(true)
    setNotice(null)
    try {
      const filename = await downloadRecapCsv(assignmentId)
      setNotice({ type: 'success', text: `Rekap nilai diunduh sebagai ${filename}.` })
    } catch (error) {
      setNotice({ type: 'failure', text: error.message })
    } finally {
      setIsDownloading(false)
    }
  }

  async function regradeOne(submission, name) {
    setBusyRegradeId(submission.id)
    setNotice(null)
    try {
      const result = await regradeSubmission(submission.id)
      if (pendingStatuses.has(result.status)) {
        setRegradePollingScope(pollingScope)
        awaitingRegradeRefresh.current = pollingScope
      }
      setNotice({
        type: 'success',
        text: `Submission ${name} dijadwalkan untuk dinilai ulang.`,
      })
    } catch (error) {
      setNotice({ type: 'failure', text: error.message })
    } finally {
      setBusyRegradeId(null)
      // Show the real state either way: it may have changed since the page was loaded.
      setReloadKey((current) => current + 1)
    }
  }

  async function regradeAll() {
    setIsRegradingAll(true)
    setNotice(null)
    try {
      const result = await regradeAssignment(assignmentId)
      if (result.queued > 0) {
        setRegradePollingScope(pollingScope)
        awaitingRegradeRefresh.current = pollingScope
      }
      setNotice({
        type: 'success',
        text: `${result.queued} submission dijadwalkan untuk dinilai ulang, ${result.skipped} dilewati.`,
      })
    } catch (error) {
      setNotice({ type: 'failure', text: error.message })
    } finally {
      setIsRegradingAll(false)
      setIsConfirmingAll(false)
      setReloadKey((current) => current + 1)
    }
  }

  return (
    <section aria-labelledby="recap-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold" id="recap-title">Rekap Nilai</h2>
          {recap && rows.length > 0 && (
            <p className="mt-1 text-sm text-muted">
              {page > 1 || recap.hasNextPage ? `Halaman ${page}: ` : ''}
              {submittedCount} dari {rows.length} mahasiswa sudah mengumpulkan.
              {!graded && ' Assignment ini tidak dinilai: submission tampil tanpa skor.'}
              {staleCount > 0 && ` ${staleCount} mahasiswa punya nilai usang.`}
            </p>
          )}
        </div>
        {recap && (
          <div className="flex flex-wrap gap-3">
            <button
              aria-hidden={isConfirmingAll}
              className="rounded-md border border-line-strong bg-surface px-4 py-2 font-medium hover:bg-raised"
              onClick={(event) => {
                setNotice(null)
                regradeAllTrigger.current = event.currentTarget
                event.currentTarget.focus()
                setIsConfirmingAll(true)
              }}
              type="button"
            >
              Nilai ulang semua
            </button>
            <button
              className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
              disabled={isDownloading}
              onClick={downloadCsv}
              type="button"
            >
              {isDownloading ? 'Mengunduh...' : 'Unduh CSV'}
            </button>
          </div>
        )}
      </div>
      {isLoading && !recap && (
        <div aria-busy="true" className="mt-4 space-y-2">
          <p className="sr-only">Memuat rekap nilai...</p>
          <Skeleton className="h-9 w-full max-w-md" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      {loadError && (
        <p className="mt-4 text-danger" role="alert">
          Gagal memuat rekap nilai: {loadError}
        </p>
      )}
      {isConfirmingAll && (
        <RegradeAllConfirmation
          isBusy={isRegradingAll}
          onConfirm={regradeAll}
          onDismiss={() => setIsConfirmingAll(false)}
          returnFocusRef={regradeAllTrigger}
        />
      )}
      <div
        className="mt-3 min-h-5 text-sm"
        role={notice?.type === 'failure' ? 'alert' : 'status'}
      >
        {notice && (
          <p className={notice.type === 'success' ? 'text-link' : 'text-danger'}>
            {notice.text}
          </p>
        )}
      </div>
      {staleCount > 0 && (
        <p className="mt-1 rounded-md border border-attention/40 bg-attention-tint px-4 py-3 text-sm text-ink">
          Test case berubah sesudah beberapa submission dinilai, jadi nilainya usang. Nilai ulang
          tidak berjalan otomatis: pakai Nilai ulang pada sel soalnya atau Nilai ulang semua.
        </p>
      )}
      {recap && recap.items.length === 0 && (
        <EmptyState className="mt-4" title="Belum ada mahasiswa yang terdaftar">
          Daftarkan mahasiswa lewat halaman Course; mereka muncul di sini setelah terdaftar.
        </EmptyState>
      )}
      {recap && recap.items.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <RowFilters counts={filterCounts} onChange={setRowFilter} value={rowFilter} />
          <label className="flex items-center gap-2 text-sm">
            <span className="sr-only">Cari mahasiswa</span>
            <input
              className="min-h-9 w-56 rounded-md border border-line-strong bg-surface px-3"
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama atau email"
              type="search"
              value={search}
            />
          </label>
          {isNarrowed && (
            <p className="text-sm text-muted">
              Menampilkan {visibleRows.length} dari {rows.length} mahasiswa
              {recap.hasNextPage || page > 1 ? ' di halaman ini' : ''}.
            </p>
          )}
        </div>
      )}
      {recap && recap.items.length > 0 && <ReadingGuide graded={graded} />}
      {recap && recap.items.length > 0 && visibleRows.length === 0 && (
        <EmptyState className="mt-3" title="Tidak ada mahasiswa yang cocok">
          <button
            className="underline"
            onClick={() => {
              setRowFilter('all')
              setSearch('')
            }}
            type="button"
          >
            Hapus filter
          </button>
        </EmptyState>
      )}
      {recap && visibleRows.length > 0 && (
        <div className="mt-3 overflow-auto rounded-lg border border-line bg-surface sm:max-h-[70vh]">
          <Table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              Nilai terbaik setiap mahasiswa per soal dan nilai totalnya
            </caption>
            <THead>
              <Tr className="border-b border-line-strong">
                <Th className={cx(headCell, 'left-0 z-20')}>Mahasiswa</Th>
                <Th className={cx(headCell, 'text-right')}>Jumlah submission</Th>
                <Th className={headCell}>Nilai total</Th>
                <Th className={headCell}>Submission terakhir</Th>
                {questions.map((column) => (
                  <Th className={headCell} key={column.id}>
                    Soal {column.position}: {column.title}
                  </Th>
                ))}
              </Tr>
            </THead>
            <TBody className="divide-y divide-line">
              {visibleRows.map((row) => {
                return (
                  <Tr className="align-top" key={row.userId}>
                    <Th className="sticky left-0 z-10 bg-surface px-4 py-3 font-normal" scope="row">
                      <span className="block font-medium">{row.name}</span>
                      <span className="block text-muted">{row.email}</span>
                    </Th>
                    <Td className="px-4 py-3 tabular-nums sm:text-right" label="Jumlah submission">
                      {row.submissionCount}
                    </Td>
                    <Td className="px-4 py-3" label="Nilai total">
                      {!graded ? (
                        <span className="text-muted">Tidak dinilai</span>
                      ) : row.totalScore === null ? (
                        <span className="text-muted">Belum dinilai</span>
                      ) : (
                        <>
                          <span className="flex items-center gap-2 whitespace-nowrap font-semibold tabular-nums">
                            {formatScore(row.totalScore, row.maxScore)}
                            <ScoreMeter max={row.maxScore} total={row.totalScore} />
                          </span>
                          {gradedQuestionCount(row, questions) < questions.length && (
                            <span className="mt-1 block whitespace-nowrap text-xs text-attention">
                              Baru {gradedQuestionCount(row, questions)} dari {questions.length} soal dinilai
                            </span>
                          )}
                        </>
                      )}
                    </Td>
                    <Td className="px-4 py-3" label="Submission terakhir">
                      <LatestSubmission graded={graded} submission={row.latestSubmission} />
                    </Td>
                    {questions.map((column) => (
                      <Td
                        className="px-4 py-3"
                        key={column.id}
                        label={`Soal ${column.position}: ${column.title}`}
                      >
                        <QuestionCell
                          busyRegradeId={busyRegradeId}
                          graded={graded}
                          name={row.name}
                          onRegrade={regradeOne}
                          submission={bestOf(row, column.id)}
                        />
                      </Td>
                    ))}
                  </Tr>
                )
              })}
            </TBody>
          </Table>
        </div>
      )}
      {recap && (page > 1 || recap.hasNextPage) && (
        <nav aria-label="Paginasi rekap nilai" className="mt-5 flex items-center gap-3">
          <button
            className="rounded-md border border-line-strong px-3 py-2 disabled:opacity-50"
            disabled={page === 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            type="button"
          >
            Sebelumnya
          </button>
          <span aria-current="page">Halaman {page}</span>
          <button
            className="rounded-md border border-line-strong px-3 py-2 disabled:opacity-50"
            disabled={!recap.hasNextPage}
            onClick={() => setPage((current) => current + 1)}
            type="button"
          >
            Berikutnya
          </button>
        </nav>
      )}
    </section>
  )
}

export default RecapPage
