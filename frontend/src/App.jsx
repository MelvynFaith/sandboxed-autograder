import { lazy, Suspense, useState } from 'react'
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
} from 'react-router-dom'
import BrandMark from './components/BrandMark.jsx'
import AuthProvider from './context/AuthContext.jsx'
import { useAuth } from './context/useAuth.js'
import AssignmentsPage from './pages/AssignmentsPage.jsx'
import CoursesPage from './pages/CoursesPage.jsx'
import HistoryPage from './pages/HistoryPage.jsx'
import LecturerAssignmentsPage from './pages/LecturerAssignmentsPage.jsx'
import AdminPage from './pages/AdminPage.jsx'
import LecturerAssignmentLayout from './pages/lecturer/LecturerAssignmentLayout.jsx'
import NewAssignmentPage from './pages/lecturer/NewAssignmentPage.jsx'
import SettingsTab from './pages/lecturer/SettingsTab.jsx'
import QuestionsTab from './pages/lecturer/QuestionsTab.jsx'
import TestCasesTab from './pages/lecturer/TestCasesTab.jsx'
import LoginPage from './pages/LoginPage.jsx'
import PasswordChangeRequiredPage from './pages/PasswordChangeRequiredPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'
import RecapPage from './pages/RecapPage.jsx'
import SubmissionCodePage from './pages/SubmissionCodePage.jsx'
import SubmissionReportPage from './pages/SubmissionReportPage.jsx'

// The problem pages bring the Markdown renderer and the code editor; they load on first visit so
// the login and list pages stay small.
const AssignmentLayout = lazy(() => import('./pages/assignment/AssignmentLayout.jsx'))
const MySubmissionsTab = lazy(() => import('./pages/assignment/MySubmissionsTab.jsx'))
const ProblemTab = lazy(() => import('./pages/assignment/ProblemTab.jsx'))
const SubmitTab = lazy(() => import('./pages/assignment/SubmitTab.jsx'))

function PageLoading() {
  return <p className="px-6 py-10 text-muted">Memuat halaman...</p>
}

const roleMenus = {
  mahasiswa: [
    { label: 'Daftar Assignment', to: '/assignments' },
    { label: 'Riwayat', to: '/history' },
  ],
  dosen: [
    { label: 'Daftar Assignment', to: '/assignments' },
    { label: 'Course', to: '/courses' },
    { label: 'Kelola Assignment', to: '/lecturer/assignments' },
  ],
  admin: [
    { label: 'Course', to: '/courses' },
    { label: 'Kelola Assignment', to: '/lecturer/assignments' },
    { label: 'Administrasi', to: '/admin' },
  ],
}

function navLinkClass({ isActive }) {
  return `rounded-md px-3 text-sm font-medium ${
    isActive ? 'bg-raised text-ink' : 'text-muted hover:bg-inset hover:text-ink'
  }`
}

function ProtectedLayout() {
  const { user, logout } = useAuth()
  const [logoutError, setLogoutError] = useState('')

  if (!user) {
    return <Navigate replace to="/login" />
  }

  // The API refuses everything else until the one-time password is replaced.
  if (user.mustChangePassword) {
    return <PasswordChangeRequiredPage />
  }

  const initial = (user.nama || user.email || '?').trim().charAt(0).toUpperCase()

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <nav
        aria-label="Navigasi utama"
        className="border-b border-line bg-surface"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-1 gap-y-1 px-4 py-2 sm:px-6">
          <Link className="mr-3 gap-2 rounded-md pr-2 font-semibold tracking-tight" to="/">
            <BrandMark />
            <span>Autograder</span>
          </Link>
          {roleMenus[user.role].map(({ label, to }) => (
            <NavLink className={navLinkClass} key={to} to={to}>
              {label}
            </NavLink>
          ))}
          <span className="ml-auto flex items-center gap-2 text-sm">
            <span
              aria-hidden="true"
              className="hidden h-7 w-7 items-center justify-center rounded-full bg-accent-tint text-xs font-semibold text-link sm:inline-flex"
            >
              {initial}
            </span>
            <span className="hidden rounded-full border border-line px-2.5 py-0.5 text-xs font-medium text-muted capitalize sm:inline">
              {user.role}
            </span>
          </span>
          <NavLink className={navLinkClass} to="/profile">
            Profil
          </NavLink>
          <button
            className="rounded-md border border-line-strong px-3 text-sm font-medium hover:bg-raised"
            onClick={async () => {
              setLogoutError('')
              try {
                await logout()
              } catch (error) {
                setLogoutError(error.message)
              }
            }}
            type="button"
          >
            Logout
          </button>
        </div>
      </nav>
      {logoutError && (
        <p className="bg-danger-tint px-6 py-3 text-sm text-danger" role="alert">
          {logoutError}
        </p>
      )}
      <Outlet />
    </div>
  )
}

// The problem page of an assignment is the student's way to submit; staff use their own pages.
function StudentRoute({ children }) {
  const { user } = useAuth()

  if (user.role !== 'mahasiswa') {
    return <Navigate replace to="/assignments" />
  }

  return children
}

function StudentHistoryRoute() {
  const { user } = useAuth()

  if (user.role !== 'mahasiswa') {
    return <Navigate replace to="/assignments" />
  }

  return <HistoryPage />
}

function LecturerAssignmentsRoute() {
  const { user } = useAuth()

  if (user.role !== 'dosen' && user.role !== 'admin') {
    return <Navigate replace to="/assignments" />
  }

  return <LecturerAssignmentsPage />
}

// The recap and the lecturer report are for the course lecturer and admins; the API enforces
// ownership, this only keeps students off pages they cannot use.
function GradingStaffRoute({ children }) {
  const { user } = useAuth()

  if (user.role !== 'dosen' && user.role !== 'admin') {
    return <Navigate replace to="/assignments" />
  }

  return children
}

function AdminRoute() {
  const { user } = useAuth()
  if (user.role !== 'admin') {
    return <Navigate replace to="/assignments" />
  }
  return <AdminPage />
}

function CoursesRoute() {
  const { user } = useAuth()

  if (user.role === 'mahasiswa') {
    return <Navigate replace to="/assignments" />
  }

  return <CoursesPage />
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<ProtectedLayout />}>
            <Route path="/" element={<Navigate replace to="/assignments" />} />
            <Route path="/assignments" element={<AssignmentsPage />} />
            <Route
              path="/assignments/:assignmentId"
              element={
                <StudentRoute>
                  <Suspense fallback={<PageLoading />}>
                    <AssignmentLayout />
                  </Suspense>
                </StudentRoute>
              }
            >
              <Route index element={<ProblemTab />} />
              <Route path="submit" element={<SubmitTab />} />
              <Route path="submissions" element={<MySubmissionsTab />} />
            </Route>
            <Route path="/courses" element={<CoursesRoute />} />
            <Route path="/history" element={<StudentHistoryRoute />} />
            <Route path="/lecturer/assignments" element={<LecturerAssignmentsRoute />} />
            <Route
              path="/lecturer/assignments/new"
              element={<GradingStaffRoute><NewAssignmentPage /></GradingStaffRoute>}
            />
            <Route
              path="/lecturer/assignments/:assignmentId"
              element={<GradingStaffRoute><LecturerAssignmentLayout /></GradingStaffRoute>}
            >
              <Route index element={<SettingsTab />} />
              <Route path="questions" element={<QuestionsTab />} />
            <Route path="testcases" element={<TestCasesTab />} />
              <Route path="recap" element={<RecapPage />} />
            </Route>
            <Route path="/admin" element={<AdminRoute />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route
              path="/submissions/:submissionId/report"
              element={<GradingStaffRoute><SubmissionReportPage /></GradingStaffRoute>}
            />
            <Route path="/submissions/:submissionId/code" element={<SubmissionCodePage />} />
          </Route>
          <Route path="*" element={<Navigate replace to="/assignments" />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
