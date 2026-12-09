import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthShell from '../components/AuthShell.jsx'
import { useAuth } from '../context/useAuth.js'
import { homeFor } from '../routes/roles.js'

// Where to go after signing in: the page the visitor was sent away from (an expired session, a link to
// a screen behind the sign-in), when it is an address inside this app; otherwise the home of the role.
// A page left by signing out on purpose is never remembered (ProtectedLayout), so the next person
// to sign in does not land in the previous person's page.
function returnPath(from) {
  return typeof from === 'string' && /^\/(?![/\\])/.test(from) && !from.startsWith('/login')
    ? from
    : null
}

function LoginPage() {
  const { user, login, sessionNotice } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isLoggingIn = useRef(false)

  useEffect(() => {
    if (user && !isLoggingIn.current) {
      navigate(returnPath(location.state?.from) ?? homeFor(user.role), { replace: true })
    }
  }, [location.state, navigate, user])

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setIsSubmitting(true)
    isLoggingIn.current = true

    try {
      const authenticatedUser = await login(email, password)
      navigate(returnPath(location.state?.from) ?? homeFor(authenticatedUser.role), { replace: true })
    } catch (loginError) {
      isLoggingIn.current = false
      setError(loginError.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthShell scene subtitle="Masuk dengan email dan kata sandi akun Anda." title="Masuk">
      {import.meta.env.VITE_USE_MOCK === 'true' && (
        <p className="mt-4 rounded-md bg-accent-tint p-3 text-sm text-link">
          Mode mock: gunakan mahasiswa@example.test, dosen@example.test, atau admin@example.test
          dengan kata sandi password123.
        </p>
      )}
      {(location.state?.notice || sessionNotice) && (
        <p className="mt-4 rounded-md bg-inset p-3 text-sm text-ink" role="status">
          {location.state?.notice || sessionNotice}
        </p>
      )}
      <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
        <div>
          <label className="mb-1.5 block text-sm font-medium" htmlFor="email">
            Email
          </label>
          <input
            autoComplete="email"
            className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2"
            id="email"
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium" htmlFor="password">
            Kata sandi
          </label>
          <input
            autoComplete="current-password"
            className="min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2"
            id="password"
            name="password"
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </div>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <button
          className="min-h-11 w-full rounded-lg bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? 'Memproses...' : 'Masuk'}
        </button>
      </form>
      <p className="mt-6 text-sm text-ink">
        Belum punya akun? <Link className="font-medium text-link underline" to="/register">Daftar</Link>
      </p>
    </AuthShell>
  )
}

export default LoginPage
