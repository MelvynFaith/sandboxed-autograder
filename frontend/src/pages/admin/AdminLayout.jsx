import { Suspense } from 'react'
import { NavLink, Outlet, useMatch } from 'react-router-dom'
import UserImport from '../../components/UserImport.jsx'
import PageHeader from '../../components/ui/PageHeader.jsx'
import { Skeleton } from '../../components/ui/Skeleton.jsx'
import { cx } from '../../components/ui/cx.js'

// One screen per job (FR-19, FR-12, FR-13, FR-14), so the administration is not one long scroll.
const sections = [
  { to: 'users', label: 'Pengguna' },
  { to: 'import', label: 'Impor akun' },
  { to: 'queue', label: 'Antrian dan worker' },
  { to: 'limits', label: 'Batas laju' },
  { to: 'audit', label: 'Audit log' },
]

function tabClass({ isActive }) {
  return cx(
    '-mb-px inline-flex min-h-11 items-center border-b-2 px-3 font-medium',
    isActive
      ? 'border-accent font-semibold text-ink'
      : 'border-transparent text-muted hover:border-line-strong hover:text-ink',
  )
}

const noop = () => {}

function AdminLayout() {
  const isImportScreen = useMatch('/admin/import') !== null

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader title="Administrasi" />
      <nav aria-label="Bagian administrasi" className="flex flex-wrap gap-1 border-b border-line">
        {sections.map((section) => (
          <NavLink className={tabClass} key={section.to} to={section.to}>
            {section.label}
          </NavLink>
        ))}
      </nav>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <Outlet />
      </Suspense>
      {/* The import keeps the one-time passwords it was given in memory only. It stays mounted (hidden
          on the other screens) so a click on another section does not throw them away unseen; leaving
          the administration or closing the tab still asks first (UserImport). */}
      <div hidden={!isImportScreen}>
        <UserImport onImported={noop} />
      </div>
    </main>
  )
}

export default AdminLayout
