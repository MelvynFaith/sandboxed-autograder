import { useEffect } from 'react'
import { getQueueStatus } from '../../api/admin.js'
import { Button } from '../../components/ui/Button.jsx'
import { Skeleton } from '../../components/ui/Skeleton.jsx'
import { dateTimeFormatter } from './constants.js'
import { LoadError } from './shared.jsx'
import { useResource } from './useResource.js'

// The page refreshes itself, so a stalled queue is seen without pressing a button.
const REFRESH_MS = 15_000

function loadQueueStatus() {
  return getQueueStatus().then((queue) => ({ ...queue, loadedAt: new Date() }))
}

// Is grading running normally (FR-13)? One block of four numbers divided by lines, with the warning
// about dead workers above them.
function QueuePage() {
  const { data, error, isLoading, retry } = useResource(loadQueueStatus)
  const stats = data && [
    { label: 'Pekerjaan di antrian', value: data.queueDepth },
    { label: 'Worker aktif', value: `${data.workersAlive} dari ${data.workersConfigured}` },
    { label: 'Submission menunggu (QUEUED)', value: data.queued },
    { label: 'Submission sedang dinilai (RUNNING)', value: data.running },
  ]

  useEffect(() => {
    const timer = window.setInterval(retry, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [retry])

  return (
    <section aria-busy={isLoading} aria-labelledby="admin-queue-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold" id="admin-queue-title">
          Antrian dan worker
        </h2>
        <Button disabled={isLoading} onClick={retry}>
          Muat ulang status antrian
        </Button>
      </div>
      {data && !error && data.workersAlive < data.workersConfigured && (
        <p className="rounded-md border border-attention/40 bg-attention-tint px-4 py-3 text-sm text-ink">
          Sebagian worker tidak berjalan; submission dinilai lebih lambat dari biasanya.
        </p>
      )}
      {error ? (
        <LoadError message={error} subject="status antrian" />
      ) : !data ? (
        <div aria-busy="true">
          <p className="sr-only">Memuat status antrian...</p>
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <dl className="grid divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          {stats.map(({ label, value }) => (
            <div className="p-4" key={label}>
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p aria-live="polite" className="text-sm text-muted" role="status">
        {data && !error && (
          <>
            Dimuat{' '}
            <time dateTime={data.loadedAt.toISOString()}>
              {dateTimeFormatter.format(data.loadedAt)} WIB
            </time>
            . Diperbarui otomatis setiap {REFRESH_MS / 1000} detik.
          </>
        )}
      </p>
    </section>
  )
}

export default QueuePage
