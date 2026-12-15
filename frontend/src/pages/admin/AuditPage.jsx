import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminAuditLogs } from '../../api/admin.js'
import { Button } from '../../components/ui/Button.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import { Skeleton } from '../../components/ui/Skeleton.jsx'
import { auditEventLabel, auditEventLabels, wibDayEnd, wibDayStart } from './auditEvents.js'
import { dateTimeFormatter, fieldClass, PAGE_SIZE } from './constants.js'
import { Table, TBody, Td, Th, THead, Tr } from '../../components/ui/Table.jsx'
import { LoadError, Pagination } from './shared.jsx'
import { useResource } from './useResource.js'

// Who did what and when (FR-12): the security events of the sandbox and the changes made by
// lecturers and administrators. Filtered by event and by day (WIB); the actor is named, not numbered.
function AuditPage() {
  const [page, setPage] = useState(1)
  const [eventType, setEventType] = useState('')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const rangeError = fromDay && toDay && toDay < fromDay ? 'Tanggal akhir tidak boleh sebelum tanggal awal.' : ''
  const load = useCallback(() => {
    // An impossible range is not sent: the server would refuse it with a less helpful message.
    if (rangeError) return Promise.reject(new Error(rangeError))
    return getAdminAuditLogs(page, PAGE_SIZE, {
      eventType,
      from: wibDayStart(fromDay),
      to: wibDayEnd(toDay),
    })
  }, [page, eventType, fromDay, toDay, rangeError])
  const { data, error, isLoading, retry } = useResource(load)
  const isFiltered = eventType !== '' || fromDay !== '' || toDay !== ''

  function change(setter) {
    return (event) => {
      setPage(1)
      setter(event.target.value)
    }
  }

  return (
    <section aria-busy={isLoading} aria-labelledby="audit-log-title" className="space-y-4">
      <h2 className="text-xl font-semibold" id="audit-log-title">
        Audit log keamanan dan administrasi
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Peristiwa
          <select className={fieldClass} onChange={change(setEventType)} value={eventType}>
            <option value="">Semua peristiwa</option>
            {Object.entries(auditEventLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Dari tanggal
          <input className={fieldClass} onChange={change(setFromDay)} type="date" value={fromDay} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Sampai tanggal
          <input className={fieldClass} onChange={change(setToDay)} type="date" value={toDay} />
        </label>
        {isFiltered && (
          <Button
            className="min-h-9"
            onClick={() => {
              setPage(1)
              setEventType('')
              setFromDay('')
              setToDay('')
            }}
            variant="ghost"
          >
            Hapus filter
          </Button>
        )}
      </div>
      <p className="text-sm text-muted">Tanggal dibaca sebagai hari WIB.</p>
      {error ? (
        <LoadError message={error} onRetry={rangeError ? undefined : retry} subject="audit log" />
      ) : !data ? (
        <div aria-busy="true" className="space-y-2">
          <p className="sr-only">Memuat audit log...</p>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState title={isFiltered ? 'Tidak ada catatan yang cocok' : 'Belum ada catatan'}>
          {isFiltered ? 'Ubah peristiwa atau rentang tanggalnya.' : 'Peristiwa keamanan dan perubahan data tercatat di sini.'}
        </EmptyState>
      ) : (
        <div
          aria-label="Catatan audit"
          className="overflow-x-auto rounded-lg border border-line bg-surface"
          role="region"
          tabIndex={0}
        >
          <Table className="min-w-full text-left text-sm">
            <caption className="sr-only">Catatan audit, yang terbaru di atas</caption>
            <THead className="bg-inset">
              <Tr>
                <Th className="p-3">Waktu</Th>
                <Th className="p-3">Peristiwa</Th>
                <Th className="p-3">Oleh</Th>
                <Th className="p-3">Rincian</Th>
              </Tr>
            </THead>
            <TBody>
              {data.items.map((entry) => (
                <Tr className="border-t border-line align-top" key={entry.id}>
                  <Td className="p-3 whitespace-nowrap" label="Waktu">
                    <time dateTime={entry.createdAt}>
                      {dateTimeFormatter.format(new Date(entry.createdAt))} WIB
                    </time>
                  </Td>
                  <Td className="p-3" label="Peristiwa">
                    <span className="block font-medium">{auditEventLabel(entry.eventType)}</span>
                    {auditEventLabel(entry.eventType) !== entry.eventType && (
                      <code className="font-mono text-xs text-muted">{entry.eventType}</code>
                    )}
                  </Td>
                  <Td className="p-3" label="Oleh">
                    {entry.actorName ? (
                      <>
                        <span className="block">{entry.actorName}</span>
                        <span className="block text-xs text-muted">{entry.actorEmail}</span>
                      </>
                    ) : (
                      <span className="text-muted">Pengguna #{entry.userId}</span>
                    )}
                  </Td>
                  <Td className="max-w-md p-3 break-words" label="Rincian">
                    <p>{entry.detail}</p>
                    <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted">
                      {entry.syscallNumber !== null && <span>Syscall ditolak: {entry.syscallNumber}</span>}
                      {entry.submissionId && (
                        <Link
                          className="inline-flex min-h-6 items-center text-link hover:underline"
                          to={`/submissions/${encodeURIComponent(entry.submissionId)}/report`}
                        >
                          Submission #{entry.submissionId}
                        </Link>
                      )}
                    </p>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
      <Pagination
        disabled={isLoading}
        hasNextPage={!error && Boolean(data?.hasNextPage)}
        label="audit log"
        noun="Audit log"
        onChange={setPage}
        page={page}
      />
    </section>
  )
}

export default AuditPage
