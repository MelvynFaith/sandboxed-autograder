import { Link } from 'react-router-dom'
import { ChevronIcon } from '../icons.js'
import { cx } from './cx.js'

// Where you are: an optional trail above the one h1 of the screen, with the actions of the screen at
// the right. The last crumb is the current page and is not a link.
function PageHeader({ title, trail = [], actions, children, className }) {
  return (
    <header className={cx('space-y-2', className)}>
      {trail.length > 0 && (
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-1 text-sm text-muted">
            {trail.map((crumb, index) => (
              <li className="flex items-center gap-1" key={crumb.label}>
                {index > 0 && <ChevronIcon size={14} />}
                {crumb.to ? (
                  <Link className="rounded-sm hover:text-ink hover:underline" to={crumb.to}>
                    {crumb.label}
                  </Link>
                ) : (
                  <span aria-current="page">{crumb.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight">{title}</h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  )
}

export default PageHeader
