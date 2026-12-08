import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getAdminUsers, setUserDisabled, updateUserRole } from '../../api/admin.js'
import DisableAccountDialog from '../../components/DisableAccountDialog.jsx'
import ResetPasswordDialog from '../../components/ResetPasswordDialog.jsx'
import { Button } from '../../components/ui/Button.jsx'
import EmptyState from '../../components/ui/EmptyState.jsx'
import { Skeleton } from '../../components/ui/Skeleton.jsx'
import { Table, TBody, Td, Th, THead, Tr } from '../../components/ui/Table.jsx'
import { useAuth } from '../../context/useAuth.js'
import ChangeRoleDialog from './ChangeRoleDialog.jsx'
import { fieldClass, PAGE_SIZE, roleLabels } from './constants.js'
import { LoadError, Pagination } from './shared.jsx'
import { useResource } from './useResource.js'

const badge = 'ml-2 inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'

// The accounts (FR-19): find one by name, email or role, change its role, reset its password,
// disable or enable it. A role is changed in one place (the select of the row), after a question.
function UsersList({ initialQuery }) {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState(initialQuery)
  const [query, setQuery] = useState(initialQuery)
  const [role, setRole] = useState('')
  const load = useCallback(() => getAdminUsers(page, PAGE_SIZE, { q: query, role }), [page, query, role])
  const { data, error, isLoading, retry, setData } = useResource(load)
  const [updatingUserId, setUpdatingUserId] = useState(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [resetting, setResetting] = useState(null)
  const [disabling, setDisabling] = useState(null)
  // { user, role } while the question about a role change is open.
  const [changingRole, setChangingRole] = useState(null)
  const [roleError, setRoleError] = useState('')
  const { user: me } = useAuth()
  const isFiltered = query !== '' || role !== ''

  function replaceUser(updatedUser) {
    setData((current) => ({
      ...current,
      items: current.items.map((entry) => (entry.id === updatedUser.id ? updatedUser : entry)),
    }))
  }

  function handleDisabled(updatedUser) {
    replaceUser(updatedUser)
    setNotice(`Akun ${updatedUser.name} dinonaktifkan.`)
  }

  async function handleEnable(user) {
    setActionError('')
    setNotice('')
    setUpdatingUserId(user.id)
    try {
      const updatedUser = await setUserDisabled(user.id, false)
      replaceUser(updatedUser)
      setNotice(`Akun ${updatedUser.name} diaktifkan kembali.`)
    } catch (enableError) {
      setActionError(enableError.message)
    } finally {
      setUpdatingUserId(null)
    }
  }

  async function confirmRoleChange() {
    const { user, role: nextRole } = changingRole
    setActionError('')
    setNotice('')
    setRoleError('')
    setUpdatingUserId(user.id)
    try {
      const updatedUser = await updateUserRole(user.id, nextRole)
      replaceUser(updatedUser)
      setChangingRole(null)
      setNotice(`Peran ${updatedUser.name} diubah menjadi ${roleLabels[updatedUser.role]}.`)
    } catch (roleChangeError) {
      setRoleError(roleChangeError.message)
    } finally {
      setUpdatingUserId(null)
    }
  }

  function applySearch(event) {
    event.preventDefault()
    setPage(1)
    setQuery(search.trim())
  }

  function clearFilters() {
    setPage(1)
    setSearch('')
    setQuery('')
    setRole('')
  }

  return (
    <section aria-busy={isLoading} aria-labelledby="admin-users-title" className="space-y-4">
      <h2 className="sr-only" id="admin-users-title">
        Pengguna
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <form className="flex flex-wrap items-center gap-2" onSubmit={applySearch} role="search">
          <label className="sr-only" htmlFor="user-search">Cari pengguna</label>
          <input
            className={`${fieldClass} w-64`}
            id="user-search"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari nama atau email"
            type="search"
            value={search}
          />
          <Button className="min-h-9" type="submit">Cari</Button>
        </form>
        <label className="flex items-center gap-2 text-sm">
          Peran
          <select
            className={fieldClass}
            onChange={(event) => {
              setPage(1)
              setRole(event.target.value)
            }}
            value={role}
          >
            <option value="">Semua peran</option>
            {Object.entries(roleLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        {isFiltered && (
          <Button className="min-h-9" onClick={clearFilters} variant="ghost">
            Hapus filter
          </Button>
        )}
      </div>
      <p aria-live="polite" className="min-h-5 text-sm text-success" role="status">
        {notice}
      </p>
      {actionError && (
        <p className="text-danger" role="alert">
          {actionError}
        </p>
      )}
      {error ? (
        <LoadError message={error} onRetry={retry} subject="pengguna" />
      ) : !data ? (
        <div aria-busy="true" className="space-y-2">
          <p className="sr-only">Memuat pengguna...</p>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState title={isFiltered ? 'Tidak ada pengguna yang cocok' : 'Belum ada pengguna'}>
          {isFiltered ? 'Ubah kata kunci atau pilih peran lain.' : 'Impor akun dari CSV di bagian Impor akun.'}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <Table className="min-w-full text-left text-sm">
            <caption className="sr-only">Akun pengguna</caption>
            <THead className="bg-inset">
              <Tr>
                <Th className="p-3">Nama</Th>
                <Th className="p-3">Email</Th>
                <Th className="p-3">Peran</Th>
                <Th className="p-3">Aksi</Th>
              </Tr>
            </THead>
            <TBody>
              {data.items.map((user) => {
                const isMe = String(me?.id) === user.id
                return (
                  <Tr className="border-t border-line" key={user.id}>
                    <Td className="p-3" label="Nama">
                      {user.name}
                      {user.mustChangePassword && (
                        <span className={`${badge} bg-attention-tint text-attention`}>
                          Menunggu ganti kata sandi
                        </span>
                      )}
                      {user.disabled && (
                        <span className={`${badge} bg-danger-tint text-danger`}>Dinonaktifkan</span>
                      )}
                    </Td>
                    <Td className="p-3" label="Email">{user.email}</Td>
                    <Td className="p-3" label="Peran">
                      <select
                        aria-label={`Ubah peran ${user.name}`}
                        className={fieldClass}
                        disabled={updatingUserId === user.id}
                        onChange={(event) => {
                          setRoleError('')
                          setChangingRole({ user, role: event.target.value })
                        }}
                        value={user.role}
                      >
                        {Object.entries(roleLabels).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </Td>
                    <Td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          aria-label={`Reset kata sandi ${user.name}`}
                          className="min-h-9"
                          disabled={isMe}
                          onClick={() => setResetting(user)}
                          title={isMe ? 'Ganti kata sandi sendiri lewat halaman Profil.' : undefined}
                        >
                          Reset
                        </Button>
                        {user.disabled ? (
                          <Button
                            aria-label={`Aktifkan akun ${user.name}`}
                            className="min-h-9"
                            disabled={updatingUserId === user.id}
                            onClick={() => handleEnable(user)}
                          >
                            Aktifkan
                          </Button>
                        ) : (
                          <Button
                            aria-label={`Nonaktifkan akun ${user.name}`}
                            className="min-h-9"
                            disabled={isMe}
                            onClick={() => setDisabling(user)}
                            title={isMe ? 'Anda tidak dapat menonaktifkan akun sendiri.' : undefined}
                          >
                            Nonaktifkan
                          </Button>
                        )}
                      </div>
                    </Td>
                  </Tr>
                )
              })}
            </TBody>
          </Table>
        </div>
      )}
      {changingRole && (
        <ChangeRoleDialog
          error={roleError}
          isChanging={updatingUserId === changingRole.user.id}
          onConfirm={confirmRoleChange}
          onDismiss={() => setChangingRole(null)}
          role={changingRole.role}
          user={changingRole.user}
        />
      )}
      {disabling && (
        <DisableAccountDialog
          onClose={() => setDisabling(null)}
          onDisabled={handleDisabled}
          user={disabling}
        />
      )}
      {resetting && (
        <ResetPasswordDialog
          onClose={() => setResetting(null)}
          onReset={replaceUser}
          user={resetting}
        />
      )}
      <Pagination
        disabled={isLoading}
        hasNextPage={!error && Boolean(data?.hasNextPage)}
        label="pengguna"
        noun="Pengguna"
        onChange={setPage}
        page={page}
      />
    </section>
  )
}

// The command palette opens this screen with ?q=, so the account it found is the one listed. The list
// starts over when the address changes to another q (the same screen stays mounted otherwise).
function UsersPage() {
  const [searchParams] = useSearchParams()
  const initialQuery = (searchParams.get('q') ?? '').slice(0, 100).trim()
  return <UsersList initialQuery={initialQuery} key={initialQuery} />
}

export default UsersPage
