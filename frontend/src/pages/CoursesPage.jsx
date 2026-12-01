import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  createCourse,
  createEnrollment,
  deleteEnrollment,
  getCourseEnrollmentsPage,
  getCoursesPage,
} from '../api/courses.js'
import EnrollmentImport from '../components/EnrollmentImport.jsx'
import FormFeedback from '../components/FormFeedback.jsx'
import { useAuth } from '../context/useAuth.js'

const PAGE_SIZE = 10

// Hidden while everything fits on one page, like the recap pagination.
function PageControls({ page, hasNext, onPageChange, label }) {
  if (page <= 1 && !hasNext) return null
  return (
    <nav aria-label={label} className="mt-4 flex items-center justify-between gap-3">
      <button
        className="rounded-md border border-line-strong px-3 py-2 text-sm font-medium hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        type="button"
      >
        Sebelumnya
      </button>
      <span className="text-sm text-muted">Halaman {page}</span>
      <button
        className="rounded-md border border-line-strong px-3 py-2 text-sm font-medium hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!hasNext}
        onClick={() => onPageChange(page + 1)}
        type="button"
      >
        Berikutnya
      </button>
    </nav>
  )
}

function CoursesPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedCourseId = searchParams.get('courseId')
  const initialCourseId = useRef(requestedCourseId)
  const requestedCourseIdRef = useRef(requestedCourseId)
  const initialCourseSelectionPending = useRef(Boolean(requestedCourseId))
  const isAdmin = user.role === 'admin'
  const [coursesPage, setCoursesPage] = useState({
    items: [],
    page: 1,
    page_size: PAGE_SIZE,
    has_next: false,
  })
  const [coursePage, setCoursePage] = useState(1)
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [enrollmentsPage, setEnrollmentsPage] = useState({
    items: [],
    page: 1,
    page_size: PAGE_SIZE,
    has_next: false,
  })
  const [enrollmentPage, setEnrollmentPage] = useState(1)
  const [courseForm, setCourseForm] = useState({
    name: '',
    code: '',
    term: '',
    lecturerEmail: '',
  })
  const [enrollmentEmail, setEnrollmentEmail] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setErrorState] = useState('')
  const [success, setSuccessState] = useState('')
  const [feedbackRevision, setFeedbackRevision] = useState(0)
  function setError(message) {
    setErrorState(message)
    if (message) setFeedbackRevision((revision) => revision + 1)
  }
  function setSuccess(message) {
    setSuccessState(message)
    if (message) setFeedbackRevision((revision) => revision + 1)
  }
  const activeCourseId = String(
    coursesPage.items.find((course) => String(course.id) === requestedCourseId)?.id ??
    coursesPage.items.find((course) => String(course.id) === selectedCourseId)?.id ??
    coursesPage.items[0]?.id ??
    '',
  )
  const activeCourse = coursesPage.items.find(
    (course) => String(course.id) === activeCourseId,
  )

  useEffect(() => {
    let isCurrent = true

    async function loadCourses() {
      let result = await getCoursesPage({ page: coursePage, pageSize: PAGE_SIZE })
      let requestedCourse = null

      if (initialCourseSelectionPending.current && initialCourseId.current) {
        const requestedCourseIdForPage = initialCourseId.current
        requestedCourse = result.items.find(
          (course) => String(course.id) === requestedCourseIdForPage,
        )
        const firstPage = result
        while (!requestedCourse && result.has_next) {
          result = await getCoursesPage({ page: result.page + 1, pageSize: PAGE_SIZE })
          requestedCourse = result.items.find(
            (course) => String(course.id) === requestedCourseIdForPage,
          )
        }
        if (!requestedCourse) {
          result = firstPage
          initialCourseSelectionPending.current = false
        } else if (result.page === coursePage) {
          initialCourseSelectionPending.current = false
        }
      } else {
        requestedCourse = result.items.find(
          (course) => String(course.id) === requestedCourseIdRef.current,
        )
      }

      if (!isCurrent) return
      const selectedId = String(requestedCourse?.id ?? result.items[0]?.id ?? '')
      setCoursesPage(result)
      setCoursePage(result.page)
      setSelectedCourseId(selectedId)
    }

    loadCourses()
      .catch((loadError) => {
        if (isCurrent) setError(loadError.message)
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false)
      })

    return () => {
      isCurrent = false
    }
  }, [coursePage])

  useEffect(() => {
    requestedCourseIdRef.current = requestedCourseId
  }, [requestedCourseId])

  useEffect(() => {
    if (!activeCourseId) return undefined
    let isCurrent = true
    getCourseEnrollmentsPage(activeCourseId, {
      page: enrollmentPage,
      pageSize: PAGE_SIZE,
    })
      .then((result) => {
        if (isCurrent) setEnrollmentsPage(result)
      })
      .catch((loadError) => {
        if (isCurrent) setError(loadError.message)
      })

    return () => {
      isCurrent = false
    }
  }, [activeCourseId, enrollmentPage])

  async function refreshEnrollments() {
    const result = await getCourseEnrollmentsPage(activeCourseId, {
      page: enrollmentPage,
      pageSize: PAGE_SIZE,
    })
    setEnrollmentsPage(result)
  }

  async function handleCourseSubmit(event) {
    event.preventDefault()
    setError('')
    setSuccess('')

    const course = {
      name: courseForm.name.trim(),
      code: courseForm.code.trim(),
      term: courseForm.term.trim(),
      lecturerEmail: courseForm.lecturerEmail.trim(),
    }
    if (!course.name || !course.code || !course.term) {
      setError('Nama Course, kode, dan term wajib diisi.')
      return
    }
    if (isAdmin && !course.lecturerEmail) {
      setError('Email dosen pengampu wajib diisi.')
      return
    }
    if (isAdmin && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(course.lecturerEmail)) {
      setError('Format email dosen pengampu tidak valid.')
      return
    }

    try {
      const created = await createCourse(course, user.role)
      setCourseForm({ name: '', code: '', term: '', lecturerEmail: '' })
      setCoursePage(1)
      setSelectedCourseId(String(created.id))
      requestedCourseIdRef.current = String(created.id)
      setSearchParams({ courseId: String(created.id) })
      const result = await getCoursesPage({ page: 1, pageSize: PAGE_SIZE })
      setCoursesPage(result)
      setSuccess('Course berhasil dibuat.')
    } catch (createError) {
      setError(createError.message)
    }
  }

  async function handleEnrollmentSubmit(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    const email = enrollmentEmail.trim()
    if (!activeCourseId || !email) {
      setError('Pilih Course dan masukkan email mahasiswa.')
      return
    }

    try {
      await createEnrollment(activeCourseId, { email })
      setEnrollmentEmail('')
      await refreshEnrollments()
      setSuccess('Mahasiswa berhasil ditambahkan ke Course.')
    } catch (createError) {
      setError(createError.message)
    }
  }

  async function handleDeleteEnrollment(userId) {
    if (!activeCourseId) return

    setError('')
    setSuccess('')
    try {
      await deleteEnrollment(activeCourseId, userId)
      await refreshEnrollments()
      setSuccess('Enrollment berhasil dihapus.')
    } catch (deleteError) {
      setError(deleteError.message)
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-2xl font-semibold">Course</h1>
      <FormFeedback
        announcementKey={feedbackRevision}
        error={error}
        success={success}
      />

      <section className="mt-6 rounded-lg border border-line bg-surface p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Buat Course baru</h2>
        <form className="mt-4 grid gap-4 md:grid-cols-3" onSubmit={handleCourseSubmit}>
          <label className="block text-sm font-medium text-ink">
            Nama
            <input
              className="mt-1 block w-full min-w-0 rounded-md border border-line-strong bg-surface p-2"
              onChange={(event) => setCourseForm((current) => ({ ...current, name: event.target.value }))}
              value={courseForm.name}
            />
          </label>
          <label className="block text-sm font-medium text-ink">
            Kode
            <input
              className="mt-1 block w-full min-w-0 rounded-md border border-line-strong bg-surface p-2"
              onChange={(event) => setCourseForm((current) => ({ ...current, code: event.target.value }))}
              value={courseForm.code}
            />
          </label>
          <label className="block text-sm font-medium text-ink">
            Term
            <input
              className="mt-1 block w-full min-w-0 rounded-md border border-line-strong bg-surface p-2"
              onChange={(event) => setCourseForm((current) => ({ ...current, term: event.target.value }))}
              value={courseForm.term}
            />
          </label>
          {isAdmin && (
            <label className="block text-sm font-medium text-ink">
              Email dosen pengampu
              <input
                className="mt-1 block w-full min-w-0 rounded-md border border-line-strong bg-surface p-2"
                autoComplete="email"
                onChange={(event) =>
                  setCourseForm((current) => ({ ...current, lecturerEmail: event.target.value }))
                }
                required
                type="email"
                value={courseForm.lecturerEmail}
              />
            </label>
          )}
          <div className="md:col-span-3">
            <button
              className="w-full rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover sm:w-auto"
              type="submit"
            >
              Simpan Course
            </button>
          </div>
        </form>
      </section>

      <section className="mt-6">
        <h2 className="text-xl font-semibold">Daftar Course</h2>
        {isLoading ? (
          <p className="mt-4 text-muted">Memuat Course...</p>
        ) : coursesPage.items.length === 0 ? (
          <p className="mt-4 text-muted">Belum ada Course yang dapat dikelola.</p>
        ) : (
          <>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {coursesPage.items.map((course) => (
                <li key={course.id}>
                  <button
                    aria-pressed={activeCourseId === String(course.id)}
                    className={`w-full rounded-lg border p-4 text-left ${
                      activeCourseId === String(course.id)
                        ? 'border-accent bg-accent-tint'
                        : 'border-line bg-surface hover:bg-raised'
                    }`}
                    onClick={() => {
                      setError('')
                      setSelectedCourseId(String(course.id))
                      requestedCourseIdRef.current = String(course.id)
                      setSearchParams({ courseId: String(course.id) })
                      setEnrollmentPage(1)
                    }}
                    type="button"
                  >
                    <span className="block font-medium">{course.code} — {course.name}</span>
                    <span className="mt-1 block text-sm text-muted">Term: {course.term}</span>
                  </button>
                </li>
              ))}
            </ul>
            <PageControls
              hasNext={coursesPage.has_next}
              label="Halaman daftar Course"
              onPageChange={(page) => {
                setError('')
                setIsLoading(true)
                setEnrollmentPage(1)
                setCoursePage(page)
              }}
              page={coursesPage.page}
            />
          </>
        )}
      </section>

      {activeCourse && (
        <section className="mt-8 rounded-lg border border-line bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Enrollment untuk {activeCourse.name}</h2>
            <Link
              className="rounded-md border border-line-strong px-3 py-1.5 text-sm font-medium text-link hover:bg-raised"
              to={`/lecturer/assignments?courseId=${encodeURIComponent(activeCourseId)}`}
            >
              Assignment &amp; test case
            </Link>
          </div>
          <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={handleEnrollmentSubmit}>
            <label className="sr-only" htmlFor="enrollment-email">Email mahasiswa</label>
            <input
              className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface p-2"
              id="enrollment-email"
              onChange={(event) => setEnrollmentEmail(event.target.value)}
              placeholder="Email mahasiswa"
              type="email"
              value={enrollmentEmail}
            />
            <button
              className="rounded-md bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover"
              type="submit"
            >
              Tambah enrollment
            </button>
          </form>
          <EnrollmentImport
            courseId={activeCourseId}
            key={activeCourseId}
            onImported={refreshEnrollments}
            setError={setError}
          />
          {enrollmentsPage.items.length === 0 ? (
            <p className="mt-4 text-muted">Belum ada mahasiswa yang terdaftar pada Course ini.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {enrollmentsPage.items.map((entry) => (
                <li
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                  key={entry.id}
                >
                  <div className="min-w-0">
                    <p className="break-words font-medium">{entry.name}</p>
                    <p className="break-all text-sm text-muted">{entry.email}</p>
                  </div>
                  <button
                    className="self-start rounded-md border border-danger/50 px-3 py-2 text-sm text-danger hover:bg-danger-tint sm:self-auto"
                    onClick={() => handleDeleteEnrollment(entry.userId)}
                    type="button"
                  >
                    Keluarkan mahasiswa
                  </button>
                </li>
              ))}
            </ul>
          )}
          <PageControls
            hasNext={enrollmentsPage.has_next}
            label="Halaman enrollment"
            onPageChange={setEnrollmentPage}
            page={enrollmentsPage.page}
          />
        </section>
      )}
    </main>
  )
}

export default CoursesPage
