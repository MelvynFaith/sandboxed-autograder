import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getProfile } from '../api/profile.js'
import ThemeSetting from '../components/ThemeSetting.jsx'
import { Button } from '../components/ui/Button.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'
import Panel from '../components/ui/Panel.jsx'
import { Skeleton } from '../components/ui/Skeleton.jsx'
import { useAuth } from '../context/useAuth.js'

const roleNames = { STUDENT: 'Mahasiswa', LECTURER: 'Dosen', ADMIN: 'Admin' }

const inputClass = 'w-full rounded-md border border-line-strong bg-surface px-3 py-2'

// A settings block: what it is about on the left, the controls on the right (stacked on a phone).
function Section({ title, description, children }) {
  return (
    <section className="grid gap-4 py-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{description}</p>
      </div>
      {children}
    </section>
  )
}

function ProfilePage() {
  const { user, updateName, changePassword } = useAuth()
  const navigate = useNavigate()
  const [profile, setProfile] = useState(null)
  const [name, setName] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repeatPassword, setRepeatPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSavingName, setIsSavingName] = useState(false)
  const [isChangingPassword, setIsChangingPassword] = useState(false)

  useEffect(() => {
    let active = true
    getProfile(user)
      .then((loadedProfile) => {
        if (active) {
          setProfile(loadedProfile)
          setName(loadedProfile.name)
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message)
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => { active = false }
  }, [user])

  async function handleNameSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    setIsSavingName(true)
    try {
      const updatedProfile = await updateName(name)
      setProfile(updatedProfile)
      setNotice('Nama berhasil diperbarui.')
    } catch (updateError) {
      setError(updateError.message)
    } finally {
      setIsSavingName(false)
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (newPassword !== repeatPassword) {
      setError('Pengulangan kata sandi baru tidak sama.')
      return
    }
    setIsChangingPassword(true)
    try {
      await changePassword(currentPassword, newPassword)
      navigate('/login', { replace: true })
    } catch (changeError) {
      setError(changeError.message)
      setIsChangingPassword(false)
    }
  }

  if (isLoading) {
    return (
      <main aria-busy="true" className="mx-auto max-w-4xl space-y-4 px-4 py-8 sm:px-6">
        <p className="sr-only">Memuat profil...</p>
        <Skeleton className="h-7 w-32" />
        <Skeleton className="h-40 w-full" />
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader title="Profil" />
      {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}
      {notice && <p className="mt-4 text-sm text-success" role="status">{notice}</p>}
      {profile && (
        <div className="mt-2 divide-y divide-line">
          <Section description="Siapa Anda di sistem ini. Email dan peran diatur administrator." title="Akun">
            <div className="space-y-4">
              <dl className="divide-y divide-line rounded-md border border-line bg-inset text-sm">
                {[
                  ['Nama', profile.name],
                  ['Email', profile.email],
                  ['Peran', roleNames[profile.role]],
                ].map(([label, value]) => (
                  <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-3" key={label}>
                    <dt className="text-muted">{label}</dt>
                    <dd className="min-w-0 break-all font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
              <Panel as="form" className="space-y-4 p-4" onSubmit={handleNameSubmit}>
                <h3 className="font-semibold">Ubah nama</h3>
                <div>
                  <label className="mb-1 block font-medium" htmlFor="profile-name">Nama tampilan</label>
                  <input
                    autoComplete="name"
                    className={inputClass}
                    id="profile-name"
                    name="name"
                    onChange={(event) => setName(event.target.value)}
                    required
                    type="text"
                    value={name}
                  />
                </div>
                <Button busy={isSavingName} type="submit" variant="primary">
                  {isSavingName ? 'Menyimpan...' : 'Simpan nama'}
                </Button>
              </Panel>
            </div>
          </Section>
          <Section description="Terang, gelap, atau mengikuti perangkat. Tersimpan di peramban ini." title="Tampilan">
            <ThemeSetting />
          </Section>
          <Section
            description="Setelah diganti, semua sesi Anda berakhir dan Anda masuk lagi dengan kata sandi baru."
            title="Keamanan"
          >
            <Panel as="form" className="space-y-4 p-4" onSubmit={handlePasswordSubmit}>
              <h3 className="font-semibold">Ganti kata sandi</h3>
              <div>
                <label className="mb-1 block font-medium" htmlFor="current-password">Kata sandi lama</label>
                <input
                  autoComplete="current-password"
                  className={inputClass}
                  id="current-password"
                  name="current-password"
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                  type="password"
                  value={currentPassword}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium" htmlFor="new-password">Kata sandi baru</label>
                <input
                  aria-describedby="profile-new-password-help"
                  autoComplete="new-password"
                  className={inputClass}
                  id="new-password"
                  name="new-password"
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                  type="password"
                  value={newPassword}
                />
                <p className="mt-1 text-sm text-muted" id="profile-new-password-help">
                  Minimal 8 karakter, bukan kata sandi yang umum, dan bukan nama atau email Anda.
                </p>
              </div>
              <div>
                <label className="mb-1 block font-medium" htmlFor="repeat-new-password">Ulangi kata sandi baru</label>
                <input
                  autoComplete="new-password"
                  className={inputClass}
                  id="repeat-new-password"
                  name="repeat-new-password"
                  onChange={(event) => setRepeatPassword(event.target.value)}
                  required
                  type="password"
                  value={repeatPassword}
                />
              </div>
              <Button busy={isChangingPassword} type="submit" variant="primary">
                {isChangingPassword ? 'Mengganti...' : 'Ganti kata sandi'}
              </Button>
            </Panel>
          </Section>
        </div>
      )}
    </main>
  )
}

export default ProfilePage
