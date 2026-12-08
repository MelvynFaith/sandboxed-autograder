import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getSubmissionReport } from '../api/submissionReport.js'
import { formatScore, verdictStyles } from '../components/gradingLabels.js'
import ReportOutputs from '../components/ReportOutputs.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { passedText } from '../components/status.js'
import { ResultStrip } from '../components/TestStrip.jsx'
import { neverRan } from '../components/reportText.js'

// The report of one submission for lecturers and admins, opened from the recap (FR-11).
function SubmissionReportPage() {
  const { submissionId } = useParams()
  const navigate = useNavigate()
  const [report, setReport] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let isCurrent = true

    async function loadReport() {
      setIsLoading(true)
      setLoadError('')
      setReport(null)
      try {
        const result = await getSubmissionReport(submissionId)
        if (isCurrent) {
          setReport(result)
        }
      } catch (error) {
        if (isCurrent) {
          setLoadError(error.message)
        }
      } finally {
        if (isCurrent) {
          setIsLoading(false)
        }
      }
    }

    loadReport()
    return () => {
      isCurrent = false
    }
  }, [submissionId])

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-md border border-line-strong bg-surface px-3 py-2 font-medium hover:bg-raised"
          onClick={() => navigate(-1)}
          type="button"
        >
          Kembali
        </button>
        <Link
          className="rounded-md border border-line-strong bg-surface px-3 py-2 font-medium hover:bg-raised"
          to={`/submissions/${encodeURIComponent(submissionId)}/code`}
        >
          Lihat kode
        </Link>
      </div>
      <h1 className="mt-4 text-2xl font-semibold">Laporan Submission</h1>
      {isLoading && <p className="mt-4 text-muted">Memuat laporan...</p>}
      {loadError && (
        <p className="mt-4 text-danger" role="alert">
          Gagal memuat laporan: {loadError}
        </p>
      )}
      {report && (
        <section aria-label={`Laporan submission ${report.submissionId}`} className="mt-4">
          <p className="text-sm text-ink">
            Skor total: {formatScore(report.totalScore, report.maxScore)}
            {report.results.length > 0 && <span className="text-muted"> · {passedText(report.results)}</span>}
          </p>
          <div className="mt-2">
            <ResultStrip results={report.results} />
          </div>
          {report.results.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Belum ada hasil test case.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {report.results.map((result, index) => (
                <li
                  className="rounded-md border border-line bg-surface p-4"
                  key={result.testCaseId ?? `result-${index}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-medium">
                      Test case {result.externalId ?? result.testCaseId ?? index + 1}
                      {result.hidden ? ' (tersembunyi)' : ''}
                    </h2>
                    <StatusBadge className={verdictStyles[result.verdict]} status={result.verdict} />
                  </div>
                  <p className="mt-2 text-sm text-ink">
                    {neverRan(result.verdict)
                      ? `Skor ${result.score}`
                      : `Skor ${result.score}, ${result.executionTimeMs} ms, ${result.memoryKb} KB`}
                  </p>
                  {!result.hidden && <ReportOutputs headingLevel={3} result={result} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  )
}

export default SubmissionReportPage
