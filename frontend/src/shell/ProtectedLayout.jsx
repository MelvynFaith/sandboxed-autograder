import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import BrandMark from '../components/BrandMark.jsx'
import ErrorBoundary from '../components/ErrorBoundary.jsx'
import FocusTrapDialog from '../components/FocusTrapDialog.jsx'
import { CloseIcon, MenuIcon, SearchIcon } from '../components/icons.js'
import { IconButton } from '../components/ui/Button.jsx'
import { PageSkeleton } from '../components/ui/Skeleton.jsx'
import { useAuth } from '../context/useAuth.js'
import PasswordChangeRequiredPage from '../pages/PasswordChangeRequiredPage.jsx'
import CommandPalette from './CommandPalette.jsx'
import { usePaletteData } from './palette/usePaletteData.js'
import { shortcutLabel, usePaletteShortcut } from './palette/useShortcut.js'
import SidebarBody from './SidebarBody.jsx'

function Brand({ onNavigate }) {
  return (
    <Link className="inline-flex items-center gap-2 rounded-md font-semibold tracking-tight" onClick={onNavigate} to="/">
      <BrandMark />
      <span>Autograder</span>
    </Link>
  )
}

// The signed-in frame. From 1024 px: a side column on the tinted frame and the page on a white sheet
// inset from the edge. Below that: a bar that floats over the page and a sheet menu from the left.
function ProtectedLayout() {
  const { user, logout, signedOutOnPurpose } = useAuth()
  const location = useLocation()
  const [logoutError, setLogoutError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const palette = usePaletteData(user?.role)
  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), [])
  usePaletteShortcut(paletteOpen, togglePalette)
  const { refresh: refreshPalette } = palette
  useEffect(() => {
    if (paletteOpen) {
      refreshPalette()
    }
  }, [paletteOpen, refreshPalette])

  if (!user) {
    // An expired session or a link to a screen behind the sign-in comes back to that screen after
    // signing in. Signing out on purpose does not: the next person must not land in this page.
    return (
      <Navigate
        replace
        state={signedOutOnPurpose ? undefined : { from: `${location.pathname}${location.search}` }}
        to="/login"
      />
    )
  }

  // The API refuses everything else until the one-time password is replaced.
  if (user.mustChangePassword) {
    return <PasswordChangeRequiredPage />
  }

  function openPalette() {
    setMenuOpen(false)
    setPaletteOpen(true)
  }

  async function handleLogout() {
    setLogoutError('')
    setMenuOpen(false)
    setPaletteOpen(false)
    try {
      await logout()
    } catch (error) {
      setLogoutError(error.message)
    }
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a
        className="sr-only rounded-md bg-surface px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-30 focus:shadow-float"
        href="#isi"
      >
        Lewati ke isi halaman
      </a>
      <aside className="fixed inset-y-0 left-0 hidden w-58 flex-col gap-4 px-3 py-4 lg:flex">
        <div className="px-2.5">
          <Brand />
        </div>
        <button
          aria-keyshortcuts="Control+K Meta+K"
          className="flex w-full items-center gap-2 rounded-md border border-line bg-surface/60 px-2.5 text-sm text-muted hover:bg-surface hover:text-ink"
          onClick={openPalette}
          type="button"
        >
          <SearchIcon />
          <span className="flex-1 text-left">Cari cepat</span>
          <kbd aria-hidden="true" className="font-mono text-[0.6875rem]">{shortcutLabel}</kbd>
        </button>
        <SidebarBody label="Navigasi utama" onLogout={handleLogout} user={user} />
      </aside>

      <header className="bar-float sticky top-0 z-10 flex h-12 items-center justify-between border-b border-line px-4 lg:hidden">
        <Brand />
        <div className="flex items-center">
          <IconButton label="Cari cepat" onClick={openPalette}>
            <SearchIcon size={20} />
          </IconButton>
          <IconButton
            aria-controls="menu-ponsel"
            aria-expanded={menuOpen}
            label="Buka menu"
            onClick={() => setMenuOpen(true)}
            ref={menuButton}
          >
            <MenuIcon size={20} />
          </IconButton>
        </div>
      </header>

      {paletteOpen && (
        <CommandPalette
          data={palette.data}
          onClose={() => setPaletteOpen(false)}
          onSignOut={handleLogout}
          role={user.role}
          status={palette.status}
        />
      )}

      {menuOpen && (
        <FocusTrapDialog
          labelledBy="menu-ponsel-judul"
          onDismiss={() => setMenuOpen(false)}
          returnFocusRef={menuButton}
          variant="sheet"
        >
          <div className="flex items-center justify-between pb-4" id="menu-ponsel">
            <p className="px-2.5 font-semibold" id="menu-ponsel-judul">
              Menu
            </p>
            <IconButton label="Tutup menu" onClick={() => setMenuOpen(false)}>
              <CloseIcon size={20} />
            </IconButton>
          </div>
          <SidebarBody
            label="Navigasi ponsel"
            onLogout={handleLogout}
            onNavigate={() => setMenuOpen(false)}
            user={user}
          />
        </FocusTrapDialog>
      )}

      <div className="lg:pl-58">
        <div
          className="min-h-[calc(100dvh-3rem)] bg-surface outline-none lg:m-2 lg:ml-0 lg:min-h-[calc(100dvh-1rem)] lg:rounded-2xl lg:border lg:border-line"
          id="isi"
          tabIndex={-1}
        >
          {logoutError && (
            <p className="bg-danger-tint px-6 py-3 text-sm text-danger" role="alert">
              {logoutError}
            </p>
          )}
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>
    </div>
  )
}

export default ProtectedLayout
