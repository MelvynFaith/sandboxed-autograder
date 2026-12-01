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

const regradableStatuses = new Set(['COMPLETED', 'FAILED'])

// The submission that counts for a student: the best graded one, or the newest while none is graded.
function countedSubmission(row) {
  return row.bestSubmission ?? row.latestSubmission
}
const POLL_INTERVAL_MS = 2000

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
  const regradeAllTrigger = useRef(null)
  const awaitingRegradeRefresh = useRef(null)
  const pollingScope = `${assignmentId}:${page}`
  const isPollingRegrades = regradePollingScope === pollingScope
  const loadKey = `${assignmentId}:${page}:${reloadKey}`
  const rows = recap?.items ?? []
  const submittedCount = rows.filter((row) => row.latestSubmission).length
  const staleCount = rows.filter((row) => countedSubmission(row)?.staleGrade).length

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
        ['QUEUED', 'RUNNING'].includes(row.latestSubmission?.status) ||
        ['QUEUED', 'RUNNING'].includes(row.bestSubmission?.status),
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

  async function regradeOne(row) {
    const submissionId = countedSubmission(row).id
    setBusyRegradeId(submissionId)
    setNotice(null)
    try {
      const result = await regradeSubmission(submissionId)
      if (['QUEUED', 'RUNNING'].includes(result.status)) {
        setRegradePollingScope(pollingScope)
        awaitingRegradeRefresh.current = pollingScope
      }
      setNotice({
        type: 'success',
        text: `Submission ${row.name} dijadwalkan untuk dinilai ulang.`,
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
              {staleCount > 0 && ` ${staleCount} nilai usang.`}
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
      {isLoading && <p className="mt-4 text-muted">Memuat rekap nilai...</p>}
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
        <p className="mt-1 rounded-md border border-danger/40 bg-danger-tint px-4 py-3 text-sm text-ink">
          Test case berubah sesudah {staleCount} submission dinilai, jadi nilainya usang. Nilai
          ulang tidak berjalan otomatis: pakai Nilai ulang pada barisnya atau Nilai ulang semua.
        </p>
      )}
      {recap && recap.items.length === 0 && (
        <p className="mt-4 rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-muted">
          Belum ada mahasiswa yang terdaftar.
        </p>
      )}
      {recap && recap.items.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Nilai submission terakhir setiap mahasiswa</caption>
            <thead>
              <tr className="border-b border-line-strong">
                <th className="px-4 py-2" scope="col">Mahasiswa</th>
                <th className="px-4 py-2 text-right" scope="col">Jumlah submission</th>
                <th className="px-4 py-2" scope="col">Status</th>
                <th className="px-4 py-2" scope="col">Nilai tertinggi</th>
                <th className="px-4 py-2" scope="col">Dikumpulkan</th>
                <th className="px-4 py-2" scope="col">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {recap.items.map((row) => {
                const latest = countedSubmission(row)
                const newest = row.latestSubmission
                return (
                  <tr className="align-top" key={row.userId}>
                    <th className="px-4 py-3 font-normal" scope="row">
                      <span className="block font-medium">{row.name}</span>
                      <span className="block text-muted">{row.email}</span>
                    </th>
                    <td className="px-4 py-3 text-right tabular-nums">{row.submissionCount}</td>
                    {latest ? (
                      <>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusStyles[latest.status]}`}
                          >
                            {statusLabels[latest.status]}
                          </span>
                          {newest.id !== latest.id && (
                            <span className="mt-1 block text-xs text-muted">
                              Terbaru: {statusLabels[newest.status]}
                            </span>
                          )}
                          <span className="mt-1 flex flex-wrap gap-2">
                            {latest.isLate && (
                              <span className="rounded-md bg-attention-tint px-2 py-0.5 text-xs font-medium text-attention">
                                Terlambat
                              </span>
                            )}
                            {latest.staleGrade && (
                              <span className="rounded-md bg-danger-tint px-2 py-0.5 text-xs font-medium text-danger">
                                Nilai usang
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
                            {formatScore(latest.totalScore, latest.maxScore)}
                            <ScoreMeter max={latest.maxScore} total={latest.totalScore} />
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <time dateTime={latest.submittedAt}>
                            {dateFormatter.format(new Date(latest.submittedAt))}
                          </time>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2">
                            <Link
                              aria-label={`Laporan ${row.name}`}
                              className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
                              to={`/submissions/${encodeURIComponent(latest.id)}/report`}
                            >
                              Laporan
                            </Link>
                            <Link
                              aria-label={`Kode ${row.name}`}
                              className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised"
                              to={`/submissions/${encodeURIComponent(latest.id)}/code`}
                            >
                              Kode
                            </Link>
                            {regradableStatuses.has(latest.status) && (
                              <button
                                aria-label={`Nilai ulang ${row.name}`}
                                className="rounded-md border border-line-strong px-3 py-1.5 font-medium hover:bg-raised disabled:opacity-60"
                                disabled={busyRegradeId === latest.id}
                                onClick={() => regradeOne(row)}
                                type="button"
                              >
                                {busyRegradeId === latest.id ? 'Menjadwalkan...' : 'Nilai ulang'}
                              </button>
                            )}
                          </div>
                        </td>
                      </>
                    ) : (
                      <td className="px-4 py-3 text-muted" colSpan={4}>
                        Belum mengumpulkan
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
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
