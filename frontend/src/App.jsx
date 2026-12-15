import { lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import AuthProvider from './context/AuthContext.jsx'
import LoginPage from './pages/LoginPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import HomeRedirect from './routes/HomeRedirect.jsx'
import RoleRoute from './routes/RoleRoute.jsx'
import { admins, staff, students } from './routes/roles.js'
import ProtectedLayout from './shell/ProtectedLayout.jsx'

// Only the pages a visitor can see before signing in are part of the first download. Every page
// behind the sign-in loads on first visit, so a student never downloads the lecturer and admin screens
// (and the Markdown renderer and code editor come with the pages that use them). One Suspense in
// ProtectedLayout covers them all.
const AssignmentsPage = lazy(() => import('./pages/AssignmentsPage.jsx'))
const CoursesPage = lazy(() => import('./pages/CoursesPage.jsx'))
const HistoryPage = lazy(() => import('./pages/HistoryPage.jsx'))
const LecturerAssignmentsPage = lazy(() => import('./pages/LecturerAssignmentsPage.jsx'))
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout.jsx'))
const AdminUsers = lazy(() => import('./pages/admin/UsersPage.jsx'))
const AdminQueue = lazy(() => import('./pages/admin/QueuePage.jsx'))
const AdminLimits = lazy(() => import('./pages/admin/LimitsPage.jsx'))
const AdminAudit = lazy(() => import('./pages/admin/AuditPage.jsx'))
const ProfilePage = lazy(() => import('./pages/ProfilePage.jsx'))
const RecapPage = lazy(() => import('./pages/RecapPage.jsx'))
const SubmissionCodePage = lazy(() => import('./pages/SubmissionCodePage.jsx'))
const SubmissionReportPage = lazy(() => import('./pages/SubmissionReportPage.jsx'))
const AssignmentLayout = lazy(() => import('./pages/assignment/AssignmentLayout.jsx'))
const MySubmissionsTab = lazy(() => import('./pages/assignment/MySubmissionsTab.jsx'))
const Workspace = lazy(() => import('./pages/assignment/Workspace.jsx'))
const LecturerAssignmentLayout = lazy(() => import('./pages/lecturer/LecturerAssignmentLayout.jsx'))
const NewAssignmentPage = lazy(() => import('./pages/lecturer/NewAssignmentPage.jsx'))
const SettingsTab = lazy(() => import('./pages/lecturer/SettingsTab.jsx'))
const QuestionsTab = lazy(() => import('./pages/lecturer/QuestionsTab.jsx'))
const TestCasesTab = lazy(() => import('./pages/lecturer/TestCasesTab.jsx'))
const PreviewTab = lazy(() => import('./pages/lecturer/PreviewTab.jsx'))

function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route element={<ProtectedLayout />}>
              <Route path="/" element={<HomeRedirect />} />
              <Route path="/assignments" element={<AssignmentsPage />} />
              <Route
                path="/assignments/:assignmentId"
                element={<RoleRoute allow={students}><AssignmentLayout /></RoleRoute>}
              >
                <Route index element={<Workspace />} />
                <Route path="submit" element={<Workspace />} />
                <Route path="submissions" element={<MySubmissionsTab />} />
              </Route>
              <Route
                path="/courses"
                element={<RoleRoute allow={staff}><CoursesPage /></RoleRoute>}
              />
              <Route
                path="/history"
                element={<RoleRoute allow={students}><HistoryPage /></RoleRoute>}
              />
              <Route
                path="/lecturer/assignments"
                element={<RoleRoute allow={staff}><LecturerAssignmentsPage /></RoleRoute>}
              />
              <Route
                path="/lecturer/assignments/new"
                element={<RoleRoute allow={staff}><NewAssignmentPage /></RoleRoute>}
              />
              <Route
                path="/lecturer/assignments/:assignmentId"
                element={<RoleRoute allow={staff}><LecturerAssignmentLayout /></RoleRoute>}
              >
                <Route index element={<SettingsTab />} />
                <Route path="questions" element={<QuestionsTab />} />
                <Route path="testcases" element={<TestCasesTab />} />
                <Route path="preview" element={<PreviewTab />} />
                <Route path="recap" element={<RecapPage />} />
              </Route>
              <Route
                path="/admin"
                element={<RoleRoute allow={admins}><AdminLayout /></RoleRoute>}
              >
                <Route index element={<Navigate replace to="users" />} />
                <Route path="users" element={<AdminUsers />} />
                {/* The import itself is rendered by the layout, which keeps it mounted. */}
                <Route path="import" element={null} />
                <Route path="queue" element={<AdminQueue />} />
                <Route path="limits" element={<AdminLimits />} />
                <Route path="audit" element={<AdminAudit />} />
              </Route>
              <Route path="/profile" element={<ProfilePage />} />
              <Route
                path="/submissions/:submissionId/report"
                element={<RoleRoute allow={staff}><SubmissionReportPage /></RoleRoute>}
              />
              <Route path="/submissions/:submissionId/code" element={<SubmissionCodePage />} />
            </Route>
            <Route path="*" element={<Navigate replace to="/assignments" />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  )
}

export default App
