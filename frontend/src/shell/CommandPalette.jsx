import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import FocusTrapDialog from '../components/FocusTrapDialog.jsx'
import { SearchIcon } from '../components/icons.js'
import { cx } from '../components/ui/cx.js'
import { saveTheme } from '../themePreference.js'
import { buildEntries, visibleGroups } from './palette/buildEntries.js'

const notes = {
  loading: 'Memuat assignment dan Course...',
  partial: 'Sebagian Course tidak bisa dimuat, jadi hasil bisa kurang lengkap.',
  error: 'Assignment dan Course tidak bisa dimuat. Halaman dan pengaturan tetap bisa dicari.',
}

const USER_SEARCH_DELAY_MS = 250
const USER_SEARCH_MIN = 2

// The accounts that match what an administrator types, asked of the server after a short pause (the
// user list is paged and can be long, so it is searched there, not in the browser). The answer is kept
// with the words it was for, so an old answer is never shown for new words.
function useUserHits(role, query) {
  const [found, setFound] = useState({ words: '', items: [] })
  const words = query.trim()
  const active = role === 'admin' && words.length >= USER_SEARCH_MIN

  useEffect(() => {
    if (!active) {
      return undefined
    }
    let isCurrent = true
    const timer = window.setTimeout(() => {
      // Loaded on demand: only an administrator ever needs the admin API in the browser.
      import('../api/admin.js')
        .then(({ getAdminUsers }) => getAdminUsers(1, 6, { q: words }))
        .then((page) => isCurrent && setFound({ words, items: page.items }))
        .catch(() => isCurrent && setFound({ words, items: [] }))
    }, USER_SEARCH_DELAY_MS)
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [active, words])

  return active && found.words === words ? found.items : []
}

function Kbd({ children }) {
  return (
    <kbd className="rounded border border-line bg-inset px-1.5 py-0.5 font-mono text-[0.6875rem] leading-none text-muted">
      {children}
    </kbd>
  )
}

// The search that opens with Ctrl+K (⌘K on a Mac) or from the button in the side column: type a few
// letters of an assignment, a Course or a screen and jump there. It is a combobox: focus stays in the
// field, the arrow keys move the highlighted result, Enter opens it, Escape closes it.
function CommandPalette({ role, data, status, onClose, onSignOut }) {
  const navigate = useNavigate()
  const listId = useId()
  const titleId = useId()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const activeRef = useRef(null)

  const users = useUserHits(role, query)
  const entries = useMemo(() => buildEntries({ role, data, users, onSignOut }), [role, data, users, onSignOut])
  const groups = useMemo(() => visibleGroups(entries, query), [entries, query])
  const flat = useMemo(() => groups.flatMap((group) => group.entries), [groups])
  const active = flat[Math.min(activeIndex, flat.length - 1)]
  const optionId = (entry) => `${listId}-${entry.id}`

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  function choose(entry) {
    onClose()
    if (entry.to) {
      navigate(entry.to)
    } else if (entry.run.type === 'theme') {
      saveTheme(entry.run.theme)
    } else {
      entry.run.handler()
    }
  }

  function handleKeyDown(event) {
    if (event.isComposing) {
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (flat.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActiveIndex((Math.min(activeIndex, flat.length - 1) + step + flat.length) % flat.length)
      }
    } else if (event.key === 'Enter' && active) {
      event.preventDefault()
      choose(active)
    }
  }

  const note = notes[status]

  return (
    <FocusTrapDialog labelledBy={titleId} onDismiss={onClose} variant="palette">
      <h2 className="sr-only" id={titleId}>
        Cari dan buka
      </h2>
      <div className="flex items-center gap-2 border-b border-line px-3">
        <SearchIcon className="shrink-0 text-muted" />
        <input
          aria-activedescendant={active ? optionId(active) : undefined}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded="true"
          aria-label="Cari assignment, Course, atau halaman"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-3 outline-none placeholder:text-muted"
          data-dialog-initial-focus
          maxLength={100}
          name="palette-query"
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
          placeholder="Ketik untuk mencari"
          role="combobox"
          spellCheck={false}
          type="text"
          value={query}
        />
        <span aria-hidden="true" className="hidden sm:inline">
          <Kbd>Esc</Kbd>
        </span>
      </div>
      <div className="max-h-[min(26rem,60dvh)] overflow-y-auto p-1.5" id={listId} role="listbox" aria-label="Hasil">
        {groups.map((group) => (
          <div aria-labelledby={`${listId}-g-${group.id}`} key={group.id} role="group">
            <p className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted" id={`${listId}-g-${group.id}`}>
              {group.label}
            </p>
            {group.entries.map((entry) => {
              const isActive = entry === active
              const Icon = entry.icon
              return (
                <div
                  aria-selected={isActive}
                  className={cx(
                    'flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm',
                    isActive ? 'bg-accent-tint text-ink' : 'text-ink',
                  )}
                  id={optionId(entry)}
                  key={entry.id}
                  onClick={() => choose(entry)}
                  onMouseMove={() => setActiveIndex(flat.indexOf(entry))}
                  ref={isActive ? activeRef : undefined}
                  role="option"
                >
                  <Icon className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  {entry.hint && <span className="shrink-0 truncate text-xs text-muted">{entry.hint}</span>}
                </div>
              )
            })}
          </div>
        ))}
        {flat.length === 0 && status !== 'loading' && (
          <p className="px-3 py-6 text-center text-sm text-muted">Tidak ada hasil untuk &ldquo;{query.trim()}&rdquo;.</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2 text-xs text-muted">
        <p>{note ?? ''}</p>
        <p aria-hidden="true" className="hidden shrink-0 items-center gap-1.5 sm:flex">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> pilih <Kbd>Enter</Kbd> buka
        </p>
      </div>
      <p aria-live="polite" className="sr-only" role="status">
        {flat.length === 0 ? 'Tidak ada hasil' : `${flat.length} hasil`}
        {note ? `. ${note}` : ''}
      </p>
    </FocusTrapDialog>
  )
}

export default CommandPalette
