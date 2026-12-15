import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App.jsx'
import {
  getAdminAuditLogs,
  getAdminUsers,
  getQueueStatus,
  getRateLimits,
  resetUserPassword,
  setUserDisabled,
  updateRateLimits,
  updateUserRole,
} from '../../api/admin.js'

vi.mock('../../api/admin.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getAdminAuditLogs: vi.fn(),
  getAdminUsers: vi.fn(),
  getQueueStatus: vi.fn(),
  getRateLimits: vi.fn(),
  resetUserPassword: vi.fn(),
  setUserDisabled: vi.fn(),
  updateRateLimits: vi.fn(),
  updateUserRole: vi.fn(),
}))

const adminUsers = {
  items: [
    { id: 'student-1', name: 'Mahasiswa Demo', email: 'student@example.test', role: 'STUDENT' },
  ],
}
const auditLogs = {
  items: [
    {
      id: 'audit-1',
      userId: 'student-1',
      actorName: 'Mahasiswa Demo',
      actorEmail: 'student@example.test',
      submissionId: null,
      eventType: 'SANDBOX_VIOLATION',
      syscallNumber: 41,
      detail: 'Percobaan koneksi ditolak',
      createdAt: '2026-10-14T08:00:00Z',
    },
  ],
}
const queueStatus = { queueDepth: 3, workersAlive: 1, workersConfigured: 2, queued: 3, running: 1 }
const rateLimits = {
  max_active_submissions: 1,
  min_submission_interval_s: 30,
  max_submissions_per_assignment: 30,
}
const notFound = () => new Error('Endpoint tidak ditemukan.')

function setUser(role) {
  localStorage.setItem('token', 'access-token')
  localStorage.setItem('refresh_token', 'refresh-token')
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 'admin-1', nama: 'Admin Demo', email: 'admin@example.test', role }),
  )
}

// Each job has its own address under /admin.
function open(section) {
  window.history.pushState({}, '', `/admin/${section}`)
}

async function rateLimitPanel() {
  return within(await screen.findByRole('region', { name: 'Batas laju submission' }))
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/admin/users')
  vi.stubEnv('VITE_USE_MOCK', 'false')
  getAdminUsers.mockResolvedValue(adminUsers)
  getAdminAuditLogs.mockResolvedValue(auditLogs)
  getQueueStatus.mockResolvedValue(queueStatus)
  getRateLimits.mockResolvedValue(rateLimits)
  updateRateLimits.mockImplementation(async (limits) => limits)
  updateUserRole.mockResolvedValue({ ...adminUsers.items[0], role: 'LECTURER' })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('AdminPage', () => {
  it('disables an account after asking, marks the row, and enables it again', async () => {
    const admin = { id: 'admin-1', name: 'Admin Demo', email: 'admin@example.test', role: 'ADMIN', disabled: false }
    const student = { id: 'student-1', name: 'Mahasiswa Demo', email: 'student@example.test', role: 'STUDENT', disabled: false }
    getAdminUsers.mockResolvedValue({ items: [admin, student] })
    setUserDisabled.mockImplementation(async (id, disabled) => ({ ...student, disabled }))
    setUser('admin')
    render(<App />)

    // An administrator cannot disable their own account.
    expect(await screen.findByRole('button', { name: 'Nonaktifkan akun Admin Demo' })).toBeDisabled()
    expect(screen.queryByText('Dinonaktifkan')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Nonaktifkan akun Mahasiswa Demo' }))
    expect(setUserDisabled).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Nonaktifkan akun' }))

    expect(await screen.findByText('Dinonaktifkan')).toBeInTheDocument()
    expect(setUserDisabled).toHaveBeenCalledWith('student-1', true)
    expect(screen.getByText('Akun Mahasiswa Demo dinonaktifkan.')).toHaveAttribute('role', 'status')

    // Enabling needs no question.
    fireEvent.click(screen.getByRole('button', { name: 'Aktifkan akun Mahasiswa Demo' }))
    await waitFor(() => expect(screen.queryByText('Dinonaktifkan')).not.toBeInTheDocument())
    expect(setUserDisabled).toHaveBeenLastCalledWith('student-1', false)
    expect(screen.getByText('Akun Mahasiswa Demo diaktifkan kembali.')).toBeInTheDocument()
  })

  it('resets the password of a user, shows the one-time password and marks the row', async () => {
    getAdminUsers.mockResolvedValue({
      items: [
        { id: 'admin-1', name: 'Admin Demo', email: 'admin@example.test', role: 'ADMIN', mustChangePassword: false },
        { id: 'student-1', name: 'Mahasiswa Demo', email: 'student@example.test', role: 'STUDENT', mustChangePassword: false },
      ],
    })
    resetUserPassword.mockResolvedValue({
      user: { id: 'student-1', name: 'Mahasiswa Demo', email: 'student@example.test', role: 'STUDENT', mustChangePassword: true },
      password: 'K7QM-2XWD-9HPT',
    })
    setUser('admin')
    render(<App />)

    // An administrator changes their own password on the profile page, not here.
    expect(await screen.findByRole('button', { name: 'Reset kata sandi Admin Demo' })).toBeDisabled()
    expect(screen.queryByText('Menunggu ganti kata sandi')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Reset kata sandi Mahasiswa Demo' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reset kata sandi' }))
    expect(await screen.findByTestId('one-time-password')).toHaveTextContent('K7QM-2XWD-9HPT')
    expect(resetUserPassword).toHaveBeenCalledWith('student-1')

    fireEvent.click(screen.getByRole('button', { name: 'Selesai' }))
    expect(screen.queryByText('K7QM-2XWD-9HPT')).not.toBeInTheDocument()
    expect(screen.getByText('Menunggu ganti kata sandi')).toBeInTheDocument()
  })

  it('changes a role only after the question that names both roles', async () => {
    setUser('admin')
    render(<App />)

    fireEvent.change(await screen.findByLabelText('Ubah peran Mahasiswa Demo'), {
      target: { value: 'LECTURER' },
    })
    const dialog = screen.getByRole('dialog', { name: 'Konfirmasi ubah peran Mahasiswa Demo' })
    expect(dialog).toHaveTextContent('dari Mahasiswa menjadi Dosen')
    expect(updateUserRole).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: 'Batal' })).toHaveFocus()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ya, ubah peran' }))

    expect(await screen.findByText('Peran Mahasiswa Demo diubah menjadi Dosen.')).toHaveAttribute(
      'role',
      'status',
    )
    expect(updateUserRole).toHaveBeenCalledWith('student-1', 'LECTURER')
    expect(screen.getByLabelText('Ubah peran Mahasiswa Demo')).toHaveValue('LECTURER')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the role when the question is dismissed, and shows a refusal inside the dialog', async () => {
    setUser('admin')
    updateUserRole.mockRejectedValueOnce(new Error('Admin terakhir tidak boleh diturunkan.'))
    render(<App />)
    const select = await screen.findByLabelText('Ubah peran Mahasiswa Demo')

    fireEvent.change(select, { target: { value: 'ADMIN' } })
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(select).toHaveValue('STUDENT')
    expect(updateUserRole).not.toHaveBeenCalled()

    fireEvent.change(select, { target: { value: 'ADMIN' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ya, ubah peran' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      'Admin terakhir tidak boleh diturunkan.',
    )
    expect(select).toHaveValue('STUDENT')
  })

  it('shows one role per row, and a badge that stays on one line', async () => {
    getAdminUsers.mockResolvedValue({
      items: [{ ...adminUsers.items[0], mustChangePassword: true }],
    })
    setUser('admin')
    render(<App />)

    const row = within(await screen.findByRole('row', { name: /Mahasiswa Demo/ }))
    expect(row.queryByText('Mahasiswa', { selector: 'td' })).not.toBeInTheDocument()
    expect(row.getByText('Menunggu ganti kata sandi')).toHaveClass('whitespace-nowrap')
  })

  it('opens the users when /admin is visited, with one tab per job', async () => {
    window.history.pushState({}, '', '/admin')
    setUser('admin')
    render(<App />)

    expect(await screen.findByText('Mahasiswa Demo')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin/users')
    const tabs = within(screen.getByRole('navigation', { name: 'Bagian administrasi' }))
    expect(tabs.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Pengguna',
      'Impor akun',
      'Antrian dan worker',
      'Batas laju',
      'Audit log',
    ])
    expect(tabs.getByRole('link', { name: 'Pengguna' })).toHaveAttribute('aria-current', 'page')
    expect(getAdminAuditLogs).not.toHaveBeenCalled()
    expect(getQueueStatus).not.toHaveBeenCalled()
  })

  it('searches users by name or email and filters them by role, from the first page', async () => {
    setUser('admin')
    render(<App />)
    await screen.findByText('Mahasiswa Demo')

    fireEvent.change(screen.getByLabelText('Cari pengguna'), { target: { value: '  demo ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }))
    await waitFor(() =>
      expect(getAdminUsers).toHaveBeenLastCalledWith(1, 50, { q: 'demo', role: '' }),
    )

    fireEvent.change(screen.getByLabelText('Peran', { selector: 'select' }), {
      target: { value: 'LECTURER' },
    })
    await waitFor(() =>
      expect(getAdminUsers).toHaveBeenLastCalledWith(1, 50, { q: 'demo', role: 'LECTURER' }),
    )
  })

  it('says when no user matches and clears the filters', async () => {
    setUser('admin')
    getAdminUsers.mockImplementation(async (_page, _size, filter) =>
      filter.q ? { items: [], hasNextPage: false } : adminUsers,
    )
    render(<App />)
    await screen.findByText('Mahasiswa Demo')

    fireEvent.change(screen.getByLabelText('Cari pengguna'), { target: { value: 'zzz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }))
    expect(await screen.findByText('Tidak ada pengguna yang cocok')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Hapus filter' }))
    expect(await screen.findByText('Mahasiswa Demo')).toBeInTheDocument()
    expect(screen.getByLabelText('Cari pengguna')).toHaveValue('')
  })

  it('names the actor in the audit log and links the submission', async () => {
    open('audit')
    getAdminAuditLogs.mockResolvedValue({
      items: [
        { ...auditLogs.items[0], submissionId: '12' },
        { ...auditLogs.items[0], id: 'audit-2', eventType: 'ROLE_CHANGED', actorName: '', actorEmail: '', userId: '9', detail: '' },
      ],
    })
    setUser('admin')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Audit log keamanan dan administrasi' })).toBeInTheDocument()
    // The table scrolls sideways when a detail is long: the scroller must be reachable with the keyboard.
    expect(await screen.findByRole('region', { name: 'Catatan audit' })).toHaveAttribute('tabindex', '0')
    const rows = within(await screen.findByRole('table')).getAllByRole('row')
    expect(within(rows[1]).getByText('Pelanggaran sandbox')).toBeInTheDocument()
    expect(within(rows[1]).getByText('SANDBOX_VIOLATION')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Mahasiswa Demo')).toBeInTheDocument()
    expect(within(rows[1]).getByText('student@example.test')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Percobaan koneksi ditolak')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Syscall ditolak: 41')).toBeInTheDocument()
    expect(within(rows[1]).getByRole('link', { name: 'Submission #12' })).toHaveAttribute(
      'href',
      '/submissions/12/report',
    )
    // An older server sends no name: the number is all there is.
    expect(within(rows[2]).getByText('Peran diubah')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Pengguna #9')).toBeInTheDocument()
  })

  it('filters the audit log by event and by WIB days, and refuses an impossible range itself', async () => {
    open('audit')
    setUser('admin')
    render(<App />)
    await screen.findByText('SANDBOX_VIOLATION')

    fireEvent.change(screen.getByLabelText('Peristiwa'), { target: { value: 'ROLE_CHANGED' } })
    fireEvent.change(screen.getByLabelText('Dari tanggal'), { target: { value: '2026-10-14' } })
    fireEvent.change(screen.getByLabelText('Sampai tanggal'), { target: { value: '2026-10-31' } })

    await waitFor(() =>
      expect(getAdminAuditLogs).toHaveBeenLastCalledWith(1, 50, {
        eventType: 'ROLE_CHANGED',
        from: '2026-10-14T00:00:00+07:00',
        // The last day is included: the API's end is the start of the day after.
        to: '2026-11-01T00:00:00+07:00',
      }),
    )

    const calls = getAdminAuditLogs.mock.calls.length
    fireEvent.change(screen.getByLabelText('Sampai tanggal'), { target: { value: '2026-10-01' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tanggal akhir tidak boleh sebelum tanggal awal.',
    )
    expect(getAdminAuditLogs).toHaveBeenCalledTimes(calls)
    expect(screen.queryByRole('button', { name: /Coba lagi/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Hapus filter' }))
    await waitFor(() =>
      expect(getAdminAuditLogs).toHaveBeenLastCalledWith(1, 50, { eventType: '', from: '', to: '' }),
    )
  })

  it('says when the filtered audit log is empty', async () => {
    open('audit')
    getAdminAuditLogs.mockResolvedValue({ items: [], hasNextPage: false })
    setUser('admin')
    render(<App />)

    fireEvent.change(await screen.findByLabelText('Peristiwa'), { target: { value: 'USER_DISABLED' } })

    expect(await screen.findByText('Tidak ada catatan yang cocok')).toBeInTheDocument()
  })

  it('shows each other screen with its own error while user management keeps working', async () => {
    setUser('admin')
    getAdminAuditLogs.mockRejectedValue(notFound())
    getQueueStatus.mockRejectedValue(notFound())
    getRateLimits.mockRejectedValue(notFound())
    render(<App />)

    for (const [section, subject] of [
      ['audit', 'audit log'],
      ['queue', 'status antrian'],
      ['limits', 'batas laju'],
    ]) {
      fireEvent.click(await screen.findByRole('link', { name: { audit: 'Audit log', queue: 'Antrian dan worker', limits: 'Batas laju' }[section] }))
      expect(
        await screen.findByText(`Gagal memuat ${subject}: Endpoint tidak ditemukan.`),
      ).toHaveAttribute('role', 'alert')
    }
    fireEvent.click(screen.getByRole('link', { name: 'Pengguna' }))
    expect(await screen.findByLabelText('Ubah peran Mahasiswa Demo')).toBeInTheDocument()
  })

  it('retries the user list alone', async () => {
    setUser('admin')
    getAdminUsers.mockRejectedValueOnce(notFound())
    render(<App />)

    expect(
      await screen.findByText('Gagal memuat pengguna: Endpoint tidak ditemukan.'),
    ).toHaveAttribute('role', 'alert')
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi memuat pengguna' }))

    expect(await screen.findByText('Mahasiswa Demo')).toBeInTheDocument()
    expect(getAdminUsers).toHaveBeenCalledTimes(2)
    expect(getAdminAuditLogs).not.toHaveBeenCalled()
  })

  it('shows the queue and worker status and reloads it', async () => {
    open('queue')
    setUser('admin')
    render(<App />)

    const queue = within(await screen.findByRole('region', { name: 'Antrian dan worker' }))
    expect(await queue.findByText('1 dari 2')).toBeInTheDocument()
    expect(queue.getByText('Pekerjaan di antrian').nextElementSibling).toHaveTextContent('3')
    expect(queue.getByText('Submission sedang dinilai (RUNNING)').nextElementSibling)
      .toHaveTextContent('1')
    expect(queue.getByText(/Sebagian worker tidak berjalan/)).toBeInTheDocument()

    getQueueStatus.mockResolvedValueOnce({ ...queueStatus, workersAlive: 2, queueDepth: 0 })
    fireEvent.click(queue.getByRole('button', { name: 'Muat ulang status antrian' }))

    expect(await queue.findByText('2 dari 2')).toBeInTheDocument()
    expect(queue.queryByText(/Sebagian worker tidak berjalan/)).not.toBeInTheDocument()
    expect(getQueueStatus).toHaveBeenCalledTimes(2)
  })

  it('saves rate limits, where 0 switches a rule off', async () => {
    open('limits')
    setUser('admin')
    render(<App />)

    const panel = await rateLimitPanel()
    const interval = await panel.findByLabelText('Jeda minimum antarsubmission (detik)')
    expect(interval).toHaveValue(30)
    expect(interval).toHaveAccessibleDescription(/Isi 0 untuk mematikan aturan ini\./)
    fireEvent.change(panel.getByLabelText('Submission aktif maksimum'), {
      target: { value: '0' },
    })
    fireEvent.change(interval, { target: { value: '60' } })
    fireEvent.click(panel.getByRole('button', { name: 'Simpan batas laju' }))

    expect(await panel.findByText('Batas laju berhasil disimpan.')).toHaveAttribute(
      'role',
      'status',
    )
    expect(updateRateLimits).toHaveBeenCalledWith({
      max_active_submissions: 0,
      min_submission_interval_s: 60,
      max_submissions_per_assignment: 30,
    })
  })

  it.each([
    ['Submission aktif maksimum', '-1', 10000],
    ['Jeda minimum antarsubmission (detik)', '86401', 86400],
    ['Submission maksimum per assignment', '10001', 10000],
    ['Submission maksimum per assignment', '2.5', 10000],
    ['Submission maksimum per assignment', '', 10000],
  ])('rejects %s = "%s" before calling the API', async (label, value, maximum) => {
    open('limits')
    setUser('admin')
    render(<App />)

    const panel = await rateLimitPanel()
    const input = await panel.findByLabelText(label)
    fireEvent.change(input, { target: { value } })
    fireEvent.click(panel.getByRole('button', { name: 'Simpan batas laju' }))

    expect(await panel.findByRole('alert')).toHaveTextContent(
      `${label} harus bilangan bulat 0 sampai ${maximum}.`,
    )
    expect(input).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(input).toHaveFocus())
    expect(updateRateLimits).not.toHaveBeenCalled()
  })

  it('shows the API message when saving rate limits fails', async () => {
    open('limits')
    setUser('admin')
    updateRateLimits.mockRejectedValueOnce(new Error('Nilai batas laju tidak valid.'))
    render(<App />)

    const panel = await rateLimitPanel()
    await panel.findByLabelText('Submission aktif maksimum')
    fireEvent.click(panel.getByRole('button', { name: 'Simpan batas laju' }))

    expect(await panel.findByRole('alert')).toHaveTextContent('Nilai batas laju tidak valid.')
    await waitFor(() =>
      expect(panel.getByRole('button', { name: 'Simpan batas laju' })).toBeEnabled(),
    )
  })

  it('paginates the user list', async () => {
    setUser('admin')
    getAdminUsers.mockImplementation(async (page) =>
      page === 1
        ? { ...adminUsers, hasNextPage: true }
        : {
            items: [
              { id: 'student-2', name: 'Mahasiswa Halaman 2', email: 'second@example.test', role: 'STUDENT' },
            ],
            hasNextPage: false,
          },
    )
    render(<App />)

    expect(await screen.findByText('Mahasiswa Demo')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Pengguna berikutnya' })).toBeEnabled(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Pengguna berikutnya' }))
    expect(await screen.findByText('Mahasiswa Halaman 2')).toBeInTheDocument()
    expect(getAdminUsers).toHaveBeenLastCalledWith(2, 50, { q: '', role: '' })
    expect(screen.getByRole('button', { name: 'Pengguna sebelumnya' })).toBeEnabled()
  })

  it('paginates the audit log and goes back to the first page when a filter changes', async () => {
    open('audit')
    setUser('admin')
    getAdminAuditLogs.mockImplementation(async (page) =>
      page === 1
        ? { ...auditLogs, hasNextPage: true }
        : {
            items: [{ ...auditLogs.items[0], id: 'audit-2', eventType: 'PAGE_TWO_EVENT' }],
            hasNextPage: false,
          },
    )
    render(<App />)

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Audit log berikutnya' })).toBeEnabled(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Audit log berikutnya' }))
    expect(await screen.findByText('PAGE_TWO_EVENT')).toBeInTheDocument()
    // A type this dashboard has no word for is shown as the API sent it.
    expect(getAdminAuditLogs).toHaveBeenLastCalledWith(2, 50, { eventType: '', from: '', to: '' })

    fireEvent.change(screen.getByLabelText('Peristiwa'), { target: { value: 'ROLE_CHANGED' } })
    await waitFor(() =>
      expect(getAdminAuditLogs).toHaveBeenLastCalledWith(1, 50, {
        eventType: 'ROLE_CHANGED',
        from: '',
        to: '',
      }),
    )
  })

  it('refreshes the queue status by itself', async () => {
    open('queue')
    setUser('admin')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(<App />)
      await screen.findByText('1 dari 2')
      expect(getQueueStatus).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(15_000)

      await waitFor(() => expect(getQueueStatus).toHaveBeenCalledTimes(2))
      expect(screen.getByText(/Diperbarui otomatis setiap 15 detik/)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the account import mounted, hidden on the other screens', async () => {
    setUser('admin')
    render(<App />)
    await screen.findByText('Mahasiswa Demo')
    expect(screen.queryByRole('heading', { name: /Impor/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Impor akun' }))
    expect(await screen.findByRole('heading', { name: /Impor akun/ })).toBeVisible()

    fireEvent.click(screen.getByRole('link', { name: 'Pengguna' }))
    await screen.findByText('Mahasiswa Demo')
    // Hidden, not unmounted: a file chosen or passwords received would still be there.
    expect(screen.queryByRole('heading', { name: /Impor akun/ })).not.toBeInTheDocument()
    expect(document.querySelector('[hidden] input[type="file"]')).not.toBeNull()
  })

  it('redirects students away from the administrator pages', async () => {
    window.history.pushState({}, '', '/admin/audit')
    setUser('mahasiswa')
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Daftar Assignment' })).toBeInTheDocument()
    expect(getAdminAuditLogs).not.toHaveBeenCalled()
  })
})
