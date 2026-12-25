import { useEffect, useState } from 'react'
import { login as requestLogin, logout as requestLogout } from '../api/auth.js'
import { updatePassword as requestPasswordChange, updateProfileName as requestProfileName } from '../api/profile.js'
import { AUTH_SESSION_INVALIDATED } from '../api/client.js'
import { clearDrafts } from '../drafts.js'
import { AuthContext } from './AuthContext.js'

const TOKEN_KEY = 'token'
const REFRESH_TOKEN_KEY = 'refresh_token'
const USER_KEY = 'user'
const roles = ['mahasiswa', 'dosen', 'admin']

function readStoredAuth() {
  const token = localStorage.getItem(TOKEN_KEY)
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY)
  const serializedUser = localStorage.getItem(USER_KEY)

  if (!token || !refreshToken || !serializedUser) {
    return null
  }

  let user
  try {
    user = JSON.parse(serializedUser)
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error
    }
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(REFRESH_TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    return null
  }

  if (
    (typeof user?.id !== 'string' && typeof user?.id !== 'number') ||
    typeof user?.nama !== 'string' ||
    typeof user?.email !== 'string' ||
    !roles.includes(user.role)
  ) {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(REFRESH_TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    return null
  }

  return { token, refreshToken, user: { ...user, id: String(user.id) } }
}

function AuthProvider({ children }) {
  const [auth, setAuth] = useState(readStoredAuth)
  const [sessionNotice, setSessionNotice] = useState('')
  // True after the user signed out or changed the password on purpose. The sign-in page then does not
  // send the next person back to the screen the previous one was on; an expired session does.
  const [signedOutOnPurpose, setSignedOutOnPurpose] = useState(false)

  useEffect(() => {
    function invalidateAuth() {
      setAuth(null)
      setSessionNotice('Sesi berakhir. Silakan masuk kembali.')
    }

    // Tabs share the session in localStorage. The browser sends this event to the other tabs only, so
    // a tab follows when another one signs out or signs in as someone else. key is null after clear().
    // The user is written last on sign-in and removed last on sign-out, so the session is whole here.
    function followOtherTab(event) {
      if (event.key === USER_KEY || event.key === null) {
        setAuth(readStoredAuth())
      }
    }

    window.addEventListener(AUTH_SESSION_INVALIDATED, invalidateAuth)
    window.addEventListener('storage', followOtherTab)
    return () => {
      window.removeEventListener(AUTH_SESSION_INVALIDATED, invalidateAuth)
      window.removeEventListener('storage', followOtherTab)
    }
  }, [])

  async function login(email, password) {
    setSessionNotice('')
    setSignedOutOnPurpose(false)
    const result = await requestLogin(email, password)
    localStorage.setItem(TOKEN_KEY, result.token)
    localStorage.setItem(REFRESH_TOKEN_KEY, result.refreshToken)
    localStorage.setItem(USER_KEY, JSON.stringify(result.user))
    setAuth(result)
    return result.user
  }

  async function logout() {
    setSignedOutOnPurpose(true)
    try {
      // The stored token, not the one from sign-in: every refresh replaces it, and the server ends the
      // session only for a refresh token that is still valid.
      await requestLogout(localStorage.getItem(REFRESH_TOKEN_KEY) ?? auth?.refreshToken)
    } catch (error) {
      setSessionNotice(`Sesi lokal sudah dihapus. Logout server gagal: ${error.message}`)
      throw error
    } finally {
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem(REFRESH_TOKEN_KEY)
      localStorage.removeItem(USER_KEY)
      // Signing out is the end of the session on purpose; an expired sign-in keeps the drafts.
      clearDrafts()
      setAuth(null)
    }
  }

  async function updateName(name) {
    const profile = await requestProfileName(name, auth.user)
    const user = { ...auth.user, nama: profile.name }
    const nextAuth = { ...auth, user }
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    setAuth(nextAuth)
    return profile
  }

  async function changePassword(currentPassword, newPassword) {
    await requestPasswordChange(currentPassword, newPassword, auth.user)
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(REFRESH_TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    clearDrafts()
    setSignedOutOnPurpose(true)
    setAuth(null)
    setSessionNotice('Kata sandi sudah diganti. Masuk dengan kata sandi baru.')
  }

  const value = {
    token: auth?.token ?? null,
    user: auth?.user ?? null,
    sessionNotice,
    signedOutOnPurpose,
    login,
    logout,
    updateName,
    changePassword,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthProvider
