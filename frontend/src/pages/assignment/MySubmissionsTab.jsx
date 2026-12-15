import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { cancelSubmission, getSubmissionHistory } from '../../api/submissionHistory.js'
import { languageLabel } from '../../api/languages.js'
import { getSubmissionReport } from '../../api/submissionReport.js'
import { subscribeToSubmissionStatus } from '../../api/submissionStatus.js'
import CancelSubmissionDialog from '../../components/CancelSubmissionDialog.jsx'
import ScoreMeter from '../../components/ScoreMeter.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import SubmissionReport from '../../components/SubmissionReport.jsx'
import { Table, TBody, Td, Th, THead, Tr } from '../../components/ui/Table.jsx'
import { dateFormatter, formatScore } from '../../components/format.js'
import {
  submissionStatusLabels,
  submissionStatusStyles,
} from '../../components/submissionLabels.js'

const PAGE_SIZE = 20
const ACTIVE = new Set(['QUEUED', 'RUNNING'])

// The student's own submissions for this assignment, newest first (FR-09), with the report of each
// opened in place (FR-10). FR-14 allows one active submission per assignment, so at most one row is
// followed live (FR-08); the list reloads when it finishes.
function MySubmissionsTab() {
  const { assignment, questions } = useOutletContext()
  // The column only says something when there is more than one question to tell apart.
  const showQuestion = questions.length > 1
  const [page, setPage] = useState(1)
  const [reloadCount, setReloadCount] = useState(0)
  const [result, setResult] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [actionMessage, setActionMessage] = useState(null)
  const [openReport, setOpenReport] = useState(null)
  const [reports, setReports] = useState({})
  const [live, setLive] = useState(null)
  const [confirmingId, setConfirmingId] = useState(null)
  const [isCancelling, setIsCancelling] = useState(false)
  const cancelTrigger = useRef(null)
  const reload = useCallback(() => setReloadCount((count) => count + 1), [])

  useEffect(() => {
    let isCurrent = true
    getSubmissionHistory({ page, pageSize: PAGE_SIZE, assignmentId: assignment.id })
      .then((next) => {
        if (isCurrent) {
          setResult(next)
          setLoadError('')
        }
      })
      .catch((error) => {
        if (isCurrent) setLoadError(error.message)
      })
    return () => {
      isCurrent = false
    }
  }, [assignment.id, page, reloadCount])

  const activeId = result?.items.find((submission) => ACTIVE.has(submission.status))?.id

  useEffect(() => {
    if (!activeId) {
      return undefined
    }
    return subscribeToSubmissionStatus(activeId, {
      onStatus: (status) => {
        setLive({ id: activeId, ...status })
        if (!ACTIVE.has(status.status)) {
          reload()
        }
      },
      onFallback: () => {},
      onError: () => {},
    })
  }, [activeId, reload])

  async function toggleReport(submissionId) {
    if (openReport === submissionId) {
      setOpenReport(null)
      return
    }
    setOpenReport(submissionId)
    if (reports[submissionId]?.report) {
      return
    }
    setReports((current) => ({ ...current, [submissionId]: { loading: true } }))
    try {
      const report = await getSubmissionReport(submissionId)
      setReports((current) => ({ ...current, [submissionId]: { report } }))
    } catch (error) {
      setReports((current) => ({ ...current, [submissionId]: { error: error.message } }))
    }
  }

  async function handleCancel(submissionId) {
    setActionMessage(null)
    setIsCancelling(true)
    try {
      await cancelSubmission(submissionId)
      setActionMessage({ type: 'success', text: 'Submission dibatalkan.' })
      reload()
    } catch (error) {
      setActionMessage({ type: 'failure', text: error.message })
    } finally {
      setIsCancelling(false)
      setConfirmingId(null)
    }
  }

  // The live status of the followed submission is newer than the list until the list reloads.
  function currentStatus(submission) {
    return live?.id === submission.id ? live.status : submission.status
  }

  function statusCell(submission) {
    const status = currentStatus(submission)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge
          className={submissionStatusStyles[status]}
          label={submissionStatusLabels[status]}
          status={status}
        />
        {status === 'RUNNING' && live?.id === submission.id && live.total_tests > 0 && (
          <span className="text-xs text-muted">
            Test {live.current_test} dari {live.total_tests}
          </span>
        )}
        {submission.isLate && (
          <span className="rounded-md bg-attention-tint px-2 py-0.5 text-xs font-medium text-attention">
            Terlambat
          </span>
        )}
      </div>
    )
  }

  return (
    <section aria-labelledby="my-submissions-heading" className="mt-6">
      <h2 className="sr-only" id="my-submissions-heading">
        Submission saya
      </h2>
      {loadError && (
        <p className="text-danger" role="alert">
          Gagal memuat submission: {loadError}
        </p>
      )}
      {actionMessage && (
        <p
          className={actionMessage.type === 'success' ? 'mb-3 text-link' : 'mb-3 text-danger'}
          role={actionMessage.type === 'success' ? 'status' : 'alert'}
        >
          {actionMessage.text}
        </p>
      )}
      {!loadError && !result && <p className="text-muted">Memuat submission...</p>}
      {result?.items.length === 0 && page === 1 && (
        <p className="text-muted">
          Belum ada submission untuk soal ini.{' '}
          <Link className="text-link hover:underline" to="../submit">
            Kirim kode
          </Link>
        </p>
      )}
      {result?.items.length > 0 && (
        // A narrow screen scrolls the table, never the page (NFR-11).
        <div className="overflow-x-auto">
          <Table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Submission saya untuk {assignment.title}</caption>
            <THead>
              <Tr className="border-b border-line-strong text-muted">
                <Th className="py-2 pr-3 font-medium">Waktu (WIB)</Th>
                {showQuestion && <Th className="py-2 pr-3 font-medium">Soal</Th>}
                <Th className="py-2 pr-3 font-medium">Bahasa</Th>
                <Th className="py-2 pr-3 font-medium">Status</Th>
                <Th className="py-2 pr-3 font-medium">Skor</Th>
                <Th className="py-2 font-medium">
                  <span className="sr-only">Aksi</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {result.items.map((submission) => {
                const report = reports[submission.id]
                const isOpen = openReport === submission.id
                return (
                  <Fragment key={submission.id}>
                    <Tr className="border-b border-line align-middle">
                      <Td className="py-3 pr-3" label="Waktu (WIB)">
                        <time dateTime={submission.submittedAt}>
                          {dateFormatter.format(new Date(submission.submittedAt))}
                        </time>
                      </Td>
                      {showQuestion && (
                        <Td className="py-3 pr-3" label="Soal">
                          {submission.questionPosition === null
                            ? '-'
                            : `Soal ${submission.questionPosition}: ${submission.questionTitle}`}
                        </Td>
                      )}
                      <Td className="py-3 pr-3" label="Bahasa">{languageLabel(submission.language)}</Td>
                      <Td className="py-3 pr-3" label="Status">{statusCell(submission)}</Td>
                      <Td className="py-3 pr-3 font-medium tabular-nums" label="Skor">
                        <span className="inline-flex items-center gap-3">
                          {formatScore(submission.totalScore, submission.maxScore)}
                          <ScoreMeter max={submission.maxScore} total={submission.totalScore} />
                        </span>
                      </Td>
                      <Td className="py-3">
                        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 leading-6">
                          {submission.status === 'COMPLETED' && (
                            <button
                              aria-controls={`report-${submission.id}`}
                              aria-expanded={isOpen}
                              className="font-medium text-link hover:underline"
                              onClick={() => toggleReport(submission.id)}
                              type="button"
                            >
                              {isOpen ? 'Tutup laporan' : 'Laporan'}
                            </button>
                          )}
                          <Link
                            className="inline-flex min-h-11 min-w-11 items-center font-medium text-link hover:underline"
                            to={`/submissions/${encodeURIComponent(submission.id)}/code`}
                          >
                            Kode
                          </Link>
                          {currentStatus(submission) === 'QUEUED' && (
                            <button
                              className="font-medium text-danger hover:underline"
                              onClick={(event) => {
                                setActionMessage(null)
                                cancelTrigger.current = event.currentTarget
                                setConfirmingId(submission.id)
                              }}
                              type="button"
                            >
                              Batalkan
                            </button>
                          )}
                        </div>
                      </Td>
                    </Tr>
                    {isOpen && (
                      <Tr className="border-b border-line">
                        <Td colSpan={showQuestion ? 6 : 5} id={`report-${submission.id}`}>
                          {report?.loading && <p className="py-3 text-muted">Memuat laporan...</p>}
                          {report?.error && (
                            <p className="py-3 text-danger" role="alert">
                              Gagal memuat laporan: {report.error}
                            </p>
                          )}
                          {report?.report && <SubmissionReport report={report.report} />}
                        </Td>
                      </Tr>
                    )}
                  </Fragment>
                )
              })}
            </TBody>
          </Table>
        </div>
      )}
      {result && (page > 1 || result.hasNextPage) && (
        <nav
          aria-label="Halaman submission"
          className="mt-4 flex items-center justify-between gap-3"
        >
          <button
            className="rounded-md border border-line-strong px-3 py-2 text-sm disabled:opacity-50"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
            type="button"
          >
            Sebelumnya
          </button>
          <span className="text-sm text-muted">Halaman {page}</span>
          <button
            className="rounded-md border border-line-strong px-3 py-2 text-sm disabled:opacity-50"
            disabled={!result.hasNextPage}
            onClick={() => setPage((current) => current + 1)}
            type="button"
          >
            Berikutnya
          </button>
        </nav>
      )}
      {confirmingId && (
        <CancelSubmissionDialog
          assignmentTitle={assignment.title}
          isCancelling={isCancelling}
          onCancel={() => handleCancel(confirmingId)}
          onDismiss={() => setConfirmingId(null)}
          returnFocusRef={cancelTrigger}
        />
      )}
    </section>
  )
}

export default MySubmissionsTab
