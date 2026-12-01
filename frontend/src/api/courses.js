import { apiRequest, throwApiError, throwMockApiError } from './client.js'
import { readLanguage } from './languages.js'

const MOCK_PAGE_SIZE = 10
const mockCourses = [
  { id: 'course-1', code: 'CS101', name: 'Pemrograman Dasar', term: '2026' },
  { id: 'course-2', code: 'CS102', name: 'Struktur Data', term: '2026' },
]
const mockEnrollments = {
  'course-1': [
    {
      id: 'enroll-1',
      user_id: 'mock-student',
      name: 'Mahasiswa Demo',
      email: 'mahasiswa@example.test',
    },
  ],
  'course-2': [],
}
const mockAssignments = [
  {
    id: 'assignment-1',
    course_id: 'course-1',
    title: 'Dasar Algoritma',
    description: 'Buat program Python untuk menyelesaikan soal algoritma dasar.',
    deadline_at: '2026-10-12T23:59:00+07:00',
    late_until_at: '2026-10-13T23:59:00+07:00',
  },
  {
    id: 'assignment-2',
    course_id: 'course-1',
    title: 'Struktur Data',
    description: 'Implementasikan struktur data yang diminta menggunakan Python.',
    deadline_at: '2026-10-19T23:59:00+07:00',
    late_until_at: '2026-10-20T23:59:00+07:00',
  },
]

function readPage(payload, readItems, label) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray(payload.items) ||
    !Number.isInteger(payload.page) ||
    payload.page < 1 ||
    !Number.isInteger(payload.page_size) ||
    payload.page_size < 1 ||
    typeof payload.has_next !== 'boolean'
  ) {
    throw new Error(`Respons daftar ${label} tidak sesuai format yang diharapkan.`)
  }

  return {
    items: readItems(payload.items),
    page: payload.page,
    page_size: payload.page_size,
    has_next: payload.has_next,
  }
}

function readCourses(payload) {
  return readPage(
    payload,
    (items) => {
      if (
        items.some(
          (course) =>
            !course ||
            typeof course !== 'object' ||
            (typeof course.id !== 'string' && typeof course.id !== 'number') ||
            typeof course.code !== 'string' ||
            typeof course.name !== 'string' ||
            typeof course.term !== 'string',
        )
      ) {
        throw new Error('Respons daftar Course tidak sesuai format yang diharapkan.')
      }

      return items.map((course) => ({
        id: String(course.id),
        code: course.code,
        name: course.name,
        term: course.term,
      }))
    },
    'Course',
  )
}

function readEnrollments(payload) {
  return readPage(
    payload,
    (items) => {
      if (
        items.some(
          (entry) =>
            !entry ||
            typeof entry !== 'object' ||
            (typeof entry.user_id !== 'string' && typeof entry.user_id !== 'number') ||
            typeof entry.name !== 'string' ||
            typeof entry.email !== 'string',
        )
      ) {
        throw new Error('Respons daftar enrollment tidak sesuai format yang diharapkan.')
      }

      return items.map((entry) => ({
        id: String(entry.id),
        userId: String(entry.user_id),
        name: entry.name,
        email: entry.email,
      }))
    },
    'enrollment',
  )
}

function readAssignments(payload) {
  return readPage(
    payload,
    (items) => {
      if (
        items.some(
          (assignment) =>
            !assignment ||
            typeof assignment !== 'object' ||
            (typeof assignment.id !== 'string' && typeof assignment.id !== 'number') ||
            (typeof assignment.course_id !== 'string' &&
              typeof assignment.course_id !== 'number') ||
            typeof assignment.title !== 'string' ||
            typeof assignment.description !== 'string' ||
            typeof assignment.deadline_at !== 'string' ||
            !Number.isFinite(Date.parse(assignment.deadline_at)) ||
            typeof assignment.late_until_at !== 'string' ||
            !Number.isFinite(Date.parse(assignment.late_until_at)),
        )
      ) {
        throw new Error('Respons daftar assignment tidak sesuai format yang diharapkan.')
      }

      return items.map((assignment) => ({
        id: String(assignment.id),
        courseId: String(assignment.course_id),
        title: assignment.title,
        description: assignment.description,
        deadlineAt: assignment.deadline_at,
        lateUntilAt: assignment.late_until_at,
        language: readLanguage(assignment.language),
      }))
    },
    'assignment',
  )
}

function mockPage(items, page, pageSize) {
  const start = (page - 1) * pageSize
  return {
    items: items.slice(start, start + pageSize),
    page,
    page_size: pageSize,
    has_next: start + pageSize < items.length,
  }
}

function visibleMockCourses() {
  const serializedUser = localStorage.getItem('user')
  const user = serializedUser ? JSON.parse(serializedUser) : null
  if (user?.role !== 'mahasiswa') {
    return mockCourses
  }

  return mockCourses.filter((course) =>
    (mockEnrollments[course.id] ?? []).some(
      (enrollment) => String(enrollment.user_id) === String(user.id),
    ),
  )
}

function queryFor(page, pageSize) {
  return `page=${page}&page_size=${pageSize}`
}

export async function getCoursesPage({ page = 1, pageSize = MOCK_PAGE_SIZE } = {}) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return readCourses(mockPage(visibleMockCourses(), page, pageSize))
  }

  const response = await apiRequest(`/courses?${queryFor(page, pageSize)}`)
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat Course (${response.status}).`)
  }

  return readCourses(await response.json())
}

export async function getCourses() {
  const courses = []
  let page = 1
  let hasNext = true

  while (hasNext) {
    const result = await getCoursesPage({ page, pageSize: 50 })
    courses.push(...result.items)
    hasNext = result.has_next
    page += 1
  }

  return courses
}

export async function createCourse(course, role) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    if (role === 'admin' && !course.lecturerEmail?.trim()) {
      await throwMockApiError(
        'invalid_request',
        'Admin wajib menentukan email dosen pengampu.',
      )
    }
    if (role === 'admin' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(course.lecturerEmail.trim())) {
      await throwMockApiError('invalid_request', 'Alamat email dosen tidak valid.')
    }
    if (role === 'admin' && course.lecturerEmail.trim() !== 'dosen@example.test') {
      if (course.lecturerEmail.trim() === 'mahasiswa@example.test') {
        await throwMockApiError(
          'invalid_request',
          'Pengguna yang dipilih bukan dosen dengan peran LECTURER.',
        )
      }
      await throwMockApiError(
        'user_not_found',
        'Dosen dengan email tersebut tidak ditemukan.',
        404,
      )
    }
    if (mockCourses.some((existing) => existing.code === course.code)) {
      await throwMockApiError('course_code_exists', 'Kode Course sudah digunakan.', 409)
    }
    const created = {
      id: `course-${mockCourses.length + 1}`,
      code: course.code,
      name: course.name,
      term: course.term,
    }
    mockCourses.push(created)
    mockEnrollments[created.id] = []
    return created
  }

  const response = await apiRequest('/courses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: course.name,
      code: course.code,
      term: course.term,
      ...(role === 'admin' ? { lecturer_email: course.lecturerEmail } : {}),
    }),
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal membuat Course (${response.status}).`)
  }

  return await response.json()
}

export async function getCourseEnrollmentsPage(courseId, { page = 1, pageSize = MOCK_PAGE_SIZE } = {}) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    return readEnrollments(mockPage(mockEnrollments[courseId] ?? [], page, pageSize))
  }

  const response = await apiRequest(
    `/courses/${encodeURIComponent(courseId)}/enrollments?${queryFor(page, pageSize)}`,
  )
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat enrollment (${response.status}).`)
  }

  return readEnrollments(await response.json())
}

export async function getCourseEnrollments(courseId) {
  return (await getCourseEnrollmentsPage(courseId)).items
}

export async function createEnrollment(courseId, { email }) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    if (email === 'dosen@example.test' || email === 'admin@example.test') {
      throw new Error('Hanya akun mahasiswa yang dapat didaftarkan.')
    }
    if (email !== 'mahasiswa@example.test') {
      throw new Error('Pengguna dengan email tersebut tidak ditemukan.')
    }

    const collection = mockEnrollments[courseId] ?? []
    if (collection.some((entry) => entry.email === email)) {
      throw new Error('Mahasiswa sudah terdaftar pada Course ini.')
    }

    const created = {
      id: `enroll-${collection.length + 1}`,
      user_id: 'mock-student',
      name: 'Mahasiswa Demo',
      email,
    }
    mockEnrollments[courseId] = [...collection, created]
    return created
  }

  const response = await apiRequest(`/courses/${encodeURIComponent(courseId)}/enrollments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal mendaftarkan mahasiswa (${response.status}).`)
  }

  return true
}

// FR-18: enrolls the students listed in a CSV file (a column named email). Accounts are not created:
// the answer lists the addresses without an account, the accounts that are not students, and the
// cells that are not an address.
export async function importEnrollmentsCsv(courseId, document) {
  if (typeof document !== 'string' || !document.trim()) {
    throw new Error('Berkas CSV tidak boleh kosong.')
  }

  if (import.meta.env.VITE_USE_MOCK === 'true') {
    const emails = document.split(/\r?\n/).slice(1).map((line) => line.trim()).filter(Boolean)
    return {
      enrolled: emails.filter((email) => email === 'mahasiswa@example.test').length,
      alreadyEnrolled: 0,
      notFound: emails.filter((email) => email !== 'mahasiswa@example.test'),
      notStudent: [],
      invalid: [],
    }
  }

  const response = await apiRequest(`/courses/${encodeURIComponent(courseId)}/enrollments/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv' },
    body: document,
  })
  if (!response.ok) {
    await throwApiError(response, `Gagal mengimpor CSV (${response.status}).`, {
      404: 'Course tidak ditemukan.',
    })
  }

  const payload = await response.json()
  const isList = (value) => Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  if (
    !Number.isInteger(payload?.enrolled) ||
    !Number.isInteger(payload?.already_enrolled) ||
    !isList(payload.not_found) ||
    !isList(payload.not_student) ||
    !Array.isArray(payload.invalid) ||
    !payload.invalid.every((row) => Number.isInteger(row?.line) && typeof row?.value === 'string')
  ) {
    throw new Error('Respons impor CSV tidak sesuai format yang diharapkan.')
  }
  return {
    enrolled: payload.enrolled,
    alreadyEnrolled: payload.already_enrolled,
    notFound: payload.not_found,
    notStudent: payload.not_student,
    invalid: payload.invalid,
  }
}

export async function deleteEnrollment(courseId, userId) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    const collection = mockEnrollments[courseId] ?? []
    mockEnrollments[courseId] = collection.filter((entry) => String(entry.user_id) !== String(userId))
    return true
  }

  const response = await apiRequest(
    `/courses/${encodeURIComponent(courseId)}/enrollments/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )
  if (!response.ok) {
    await throwApiError(response, `Gagal menghapus enrollment (${response.status}).`)
  }
  return true
}

export async function getCourseAssignmentsPage(
  courseId,
  { page = 1, pageSize = MOCK_PAGE_SIZE } = {},
) {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    const items = mockAssignments.filter(
      (assignment) => String(assignment.course_id) === String(courseId),
    )
    return readAssignments(mockPage(items, page, pageSize))
  }

  const response = await apiRequest(
    `/courses/${encodeURIComponent(courseId)}/assignments?${queryFor(page, pageSize)}`,
  )
  if (!response.ok) {
    await throwApiError(response, `Gagal memuat assignment (${response.status}).`)
  }

  return readAssignments(await response.json())
}
