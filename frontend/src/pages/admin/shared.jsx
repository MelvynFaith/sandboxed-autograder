import { Button } from '../../components/ui/Button.jsx'

export function LoadError({ message, onRetry, subject }) {
  return (
    <div className="space-y-2">
      <p className="text-danger" role="alert">
        Gagal memuat {subject}: {message}
      </p>
      {onRetry && (
        <Button aria-label={`Coba lagi memuat ${subject}`} onClick={onRetry}>
          Coba lagi
        </Button>
      )}
    </div>
  )
}

export function Pagination({ disabled, hasNextPage, label, noun, onChange, page }) {
  return (
    <nav aria-label={`Paginasi ${label}`} className="flex flex-wrap items-center gap-3">
      <Button disabled={page === 1 || disabled} onClick={() => onChange(page - 1)}>
        {noun} sebelumnya
      </Button>
      <span aria-current="page">Halaman {label} {page}</span>
      <Button disabled={!hasNextPage || disabled} onClick={() => onChange(page + 1)}>
        {noun} berikutnya
      </Button>
    </nav>
  )
}
