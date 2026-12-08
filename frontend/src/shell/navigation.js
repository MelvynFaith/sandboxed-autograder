import { AdminIcon, AssignmentIcon, CourseIcon, HistoryIcon, ManageIcon } from '../components/icons.js'

// What each role can open from the side menu (the SRS roles, in the names the API uses). The sections
// of a role can be reached from here only; deeper screens link to each other.
export const roleMenus = {
  mahasiswa: [
    { label: 'Daftar Assignment', to: '/assignments', icon: AssignmentIcon },
    { label: 'Riwayat', to: '/history', icon: HistoryIcon },
  ],
  dosen: [
    { label: 'Daftar Assignment', to: '/assignments', icon: AssignmentIcon },
    { label: 'Course', to: '/courses', icon: CourseIcon },
    { label: 'Kelola Assignment', to: '/lecturer/assignments', icon: ManageIcon },
  ],
  admin: [
    { label: 'Course', to: '/courses', icon: CourseIcon },
    { label: 'Kelola Assignment', to: '/lecturer/assignments', icon: ManageIcon },
    { label: 'Administrasi', to: '/admin', icon: AdminIcon },
  ],
}
