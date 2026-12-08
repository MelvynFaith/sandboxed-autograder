import { cx } from './cx.js'

// A grey block where content will be. It is hidden from assistive technology; the screen that shows
// skeletons announces loading through its own status text.
export function Skeleton({ className }) {
  return <div aria-hidden="true" className={cx('animate-pulse rounded-md bg-raised', className)} />
}

// A page-sized placeholder: a title bar and a few rows.
export function PageSkeleton({ rows = 4 }) {
  return (
    <div aria-busy="true" className="space-y-4 px-4 py-8 sm:px-6">
      <p className="sr-only" role="status">
        Memuat halaman
      </p>
      <Skeleton className="h-7 w-56" />
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton className="h-12 w-full" key={index} />
      ))}
    </div>
  )
}
