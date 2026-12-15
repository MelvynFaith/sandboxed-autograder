import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  createCourse,
  createEnrollment,
  deleteEnrollment,
  getCourseEnrollmentsPage,
  getCoursesPage,
} from '../api/courses.js'
import EnrollmentImport from '../components/EnrollmentImport.jsx'
import FormFeedback from '../components/FormFeedback.jsx'
import { Button, ButtonLink } from '../components/ui/Button.jsx'
import EmptyState from '../components/ui/EmptyState.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'
import Panel from '../components/ui/Panel.jsx'
import { Skeleton } from '../components/ui/Skeleton.jsx'
import { cx } from '../components/ui/cx.js'
import { PlusIcon } from '../components/icons.js'
import { useAuth } from '../context/useAuth.js'
import CreateCourseDialog from './courses/CreateCourseDialog.jsx'
import RemoveEnrollmentDialog from './courses/RemoveEnrollmentDialog.jsx'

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
  const [isCreatingCourse, setIsCreatingCourse] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const createTrigger = useRef(null)
  const removeTrigger = useRef(null)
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

  // Called by the create dialog, which shows the message of a failure itself.
  async function handleCreateCourse(course) {
    setError('')
    setSuccess('')
    const created = await createCourse(course, user.role)
    setIsCreatingCourse(false)
    setCoursePage(1)
    setSelectedCourseId(String(created.id))
    requestedCourseIdRef.current = String(created.id)
    setSearchParams({ courseId: String(created.id) })
    try {
      setCoursesPage(await getCoursesPage({ page: 1, pageSize: PAGE_SIZE }))
      setSuccess('Course berhasil dibuat.')
    } catch (loadError) {
      setError(loadError.message)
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

  async function handleDeleteEnrollment() {
    if (!activeCourseId || !removing) return

    setError('')
    setSuccess('')
    setIsRemoving(true)
    try {
      await deleteEnrollment(activeCourseId, removing.userId)
      await refreshEnrollments()
      setSuccess('Enrollment berhasil dihapus.')
    } catch (deleteError) {
      setError(deleteError.message)
    } finally {
      setIsRemoving(false)
      setRemoving(null)
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader
        actions={
          <Button
            onClick={(event) => {
              createTrigger.current = event.currentTarget
              setError('')
              setSuccess('')
              setIsCreatingCourse(true)
            }}
            variant="primary"
          >
            <PlusIcon size={16} />
            Course baru
          </Button>
        }
        title="Course"
      />
      <FormFeedback announcementKey={feedbackRevision} error={error} success={success} />
      {isCreatingCourse && (
        <CreateCourseDialog
          isAdmin={isAdmin}
          onCreate={handleCreateCourse}
          onDismiss={() => setIsCreatingCourse(false)}
          returnFocusRef={createTrigger}
        />
      )}
      {removing && activeCourse && (
        <RemoveEnrollmentDialog
          courseName={activeCourse.name}
          isRemoving={isRemoving}
          onConfirm={handleDeleteEnrollment}
          onDismiss={() => setRemoving(null)}
          returnFocusRef={removeTrigger}
          student={removing}
        />
      )}

      {isLoading && (
        <div aria-busy="true" className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <p className="sr-only">Memuat Course...</p>
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}
      {!isLoading && coursesPage.items.length === 0 && (
        <EmptyState title="Belum ada Course yang dapat dikelola">
          Buat Course lebih dulu; assignment dan mahasiswa menempel pada Course.
        </EmptyState>
      )}
      {!isLoading && coursesPage.items.length > 0 && (
        <div className="grid items-start gap-6 lg:grid-cols-[18rem_1fr]">
          <section aria-labelledby="course-list-title">
            <h2 className="sr-only" id="course-list-title">Daftar Course</h2>
            <ul className="space-y-1.5">
              {coursesPage.items.map((course) => {
                const isActive = activeCourseId === String(course.id)
                return (
                  <li key={course.id}>
                    <button
                      aria-pressed={isActive}
                      className={cx(
                        'w-full rounded-lg border px-3 py-2.5 text-left transition-colors',
                        isActive
                          ? 'border-primary bg-inset'
                          : 'border-line bg-surface hover:bg-raised',
                      )}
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
                      <span className="mt-0.5 block text-sm text-muted">Term: {course.term}</span>
                    </button>
                  </li>
                )
              })}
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
          </section>

          {activeCourse && (
            <Panel className="p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Enrollment untuk {activeCourse.name}</h2>
                  <p className="text-sm text-muted">
                    {activeCourse.code} · Term {activeCourse.term}
                  </p>
                </div>
                <ButtonLink
                  to={`/lecturer/assignments?courseId=${encodeURIComponent(activeCourseId)}`}
                >
                  Assignment &amp; test case
                </ButtonLink>
              </div>
              <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={handleEnrollmentSubmit}>
                <label className="sr-only" htmlFor="enrollment-email">Email mahasiswa</label>
                <input
                  className="min-h-9 min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-3"
                  id="enrollment-email"
                  onChange={(event) => setEnrollmentEmail(event.target.value)}
                  placeholder="Email mahasiswa"
                  type="email"
                  value={enrollmentEmail}
                />
                <Button className="min-h-9" type="submit" variant="primary">
                  Tambah enrollment
                </Button>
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
                      <Button
                        aria-label={`Keluarkan ${entry.name}`}
                        className="min-h-9 self-start sm:self-auto"
                        onClick={(event) => {
                          removeTrigger.current = event.currentTarget
                          setRemoving(entry)
                        }}
                      >
                        Keluarkan
                      </Button>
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
            </Panel>
          )}
        </div>
      )}
    </main>
  )
}

export default CoursesPage
