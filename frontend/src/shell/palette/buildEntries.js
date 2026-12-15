import {
  AssignmentIcon,
  CourseIcon,
  ManageIcon,
  AdminIcon,
  PlusIcon,
  ProfileIcon,
  LogoutIcon,
  ThemeIcon,
} from '../../components/icons.js'
import { THEMES } from '../../themePreference.js'
import { roleMenus } from '../navigation.js'
import { rankEntries } from './matching.js'

// The command palette lists four kinds of entries. A "link" opens a screen; an "action" does something
// on the spot. Order is the order of the groups on screen.
export const groups = [
  { id: 'page', label: 'Halaman' },
  { id: 'assignment', label: 'Assignment' },
  { id: 'course', label: 'Course' },
  { id: 'user', label: 'Pengguna' },
  { id: 'recap', label: 'Rekap nilai' },
  { id: 'action', label: 'Pengaturan' },
]

// How many of a group show: a short list while nothing is typed, a longer one once something is.
const idleLimit = { page: 12, assignment: 4, course: 4, user: 0, recap: 0, action: 5 }
const typedLimit = 8

const themeLabels = { system: 'Ikuti sistem', light: 'Terang', dark: 'Gelap' }

const wibDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Jakarta',
})

function deadlineHint(assignment) {
  return assignment.deadlineAt ? `Tenggat ${wibDate.format(new Date(assignment.deadlineAt))}` : 'Tanpa deadline'
}

// The screens of the administration, which the side menu reaches through one item ("Administrasi").
const adminPages = [
  { to: '/admin/users', label: 'Pengguna', keywords: 'akun peran role nonaktif reset kata sandi' },
  { to: '/admin/import', label: 'Impor akun', keywords: 'csv massal akun baru' },
  { to: '/admin/queue', label: 'Antrian dan worker', keywords: 'queue penilaian status' },
  { to: '/admin/limits', label: 'Batas laju', keywords: 'rate limit pengiriman' },
  { to: '/admin/audit', label: 'Audit log', keywords: 'jejak kejadian keamanan' },
]

function pageEntries(role) {
  const pages = roleMenus[role].map(({ label, to, icon }) => ({
    id: `page:${to}`,
    group: 'page',
    label,
    to,
    icon,
  }))
  if (role !== 'mahasiswa') {
    pages.push({
      id: 'page:/lecturer/assignments/new',
      group: 'page',
      label: 'Assignment baru',
      keywords: 'buat tambah new',
      to: '/lecturer/assignments/new',
      icon: PlusIcon,
    })
  }
  if (role === 'admin') {
    for (const page of adminPages) {
      pages.push({ id: `page:${page.to}`, group: 'page', ...page, hint: 'Administrasi', icon: AdminIcon })
    }
  }
  pages.push({ id: 'page:/profile', group: 'page', label: 'Profil', keywords: 'akun nama kata sandi password', to: '/profile', icon: ProfileIcon })
  return pages
}

function assignmentEntries(role, assignments, courseById) {
  const staff = role !== 'mahasiswa'
  const entries = []
  for (const assignment of assignments) {
    const course = courseById.get(assignment.courseId)
    const hint = [course?.code, deadlineHint(assignment)].filter(Boolean).join(' · ')
    const base = staff ? `/lecturer/assignments/${assignment.id}` : `/assignments/${assignment.id}`
    entries.push({
      id: `assignment:${assignment.id}`,
      group: 'assignment',
      label: assignment.title,
      hint,
      keywords: course?.name ?? '',
      to: base,
      icon: staff ? ManageIcon : AssignmentIcon,
    })
    if (staff) {
      entries.push({
        id: `recap:${assignment.id}`,
        group: 'recap',
        label: `Rekap ${assignment.title}`,
        hint,
        keywords: `nilai ${course?.name ?? ''}`,
        to: `${base}/recap`,
        icon: ManageIcon,
      })
    }
  }
  return entries
}

function courseEntries(courses) {
  return courses.map((course) => ({
    id: `course:${course.id}`,
    group: 'course',
    label: course.name,
    hint: `${course.code} · ${course.term}`,
    keywords: course.code,
    to: `/courses?courseId=${encodeURIComponent(course.id)}`,
    icon: CourseIcon,
  }))
}

// Accounts the server found for the typed words (administrators only): each opens the user list
// filtered to that account.
function userEntries(users) {
  return users.map((user) => ({
    id: `user:${user.id}`,
    group: 'user',
    label: user.name,
    hint: user.email,
    keywords: user.role,
    to: `/admin/users?q=${encodeURIComponent(user.email)}`,
    icon: ProfileIcon,
  }))
}

function settingEntries(onSignOut) {
  return [
    ...THEMES.map((theme) => ({
      id: `action:theme:${theme}`,
      group: 'action',
      label: `Tampilan: ${themeLabels[theme]}`,
      keywords: 'tema mode terang gelap sistem theme dark light',
      run: { type: 'theme', theme },
      icon: ThemeIcon,
    })),
    {
      id: 'action:logout',
      group: 'action',
      label: 'Keluar',
      keywords: 'logout sign out akhiri sesi',
      run: { type: 'signOut', handler: onSignOut },
      icon: LogoutIcon,
    },
  ]
}

// Everything the palette can offer this user right now, in the order of `groups`. `data` holds what
// the API gave for the signed-in role: a student gets their assignments; staff also the Courses.
export function buildEntries({ role, data, users = [], onSignOut }) {
  const courseById = new Map(data.courses.map((course) => [course.id, course]))
  return [
    ...pageEntries(role),
    ...assignmentEntries(role, data.assignments, courseById),
    ...(role === 'mahasiswa' ? [] : courseEntries(data.courses)),
    ...(role === 'admin' ? userEntries(users) : []),
    ...settingEntries(onSignOut),
  ]
}

// What is on screen for a query: the matching entries per group, capped, in the order of `groups`,
// with the groups that have nothing left out. While nothing is typed the "recap" entries stay hidden
// (they double every assignment and only help when the person is looking for one).
export function visibleGroups(entries, query) {
  const typed = query.trim() !== ''
  return groups
    .map((group) => {
      const inGroup = entries.filter((entry) => entry.group === group.id)
      const limit = typed ? typedLimit : idleLimit[group.id]
      return { ...group, entries: rankEntries(inGroup, query).slice(0, limit) }
    })
    .filter((group) => group.entries.length > 0)
}
