import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { getCourseAssignmentsPage, getCoursesPage } from '../api/courses.js'
import { getSubmissionHistory } from '../api/submissionHistory.js'
import DeadlineTime from '../components/DeadlineTime.jsx'
import KindBadge from '../components/KindBadge.jsx'
import ScoreMeter from '../components/ScoreMeter.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import {
  submissionStatusLabels,
  submissionStatusStyles,
} from '../components/submissionLabels.js'
import EmptyState from '../components/ui/EmptyState.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'
import Panel from '../components/ui/Panel.jsx'
import { Skeleton } from '../components/ui/Skeleton.jsx'
import { cx } from '../components/ui/cx.js'
import { useAuth } from '../context/useAuth.js'
import { homeFor } from '../routes/roles.js'
import { byDeadline, needsWork, summarizeSubmissions } from './assignmentProgress.js'
import {
  submissionWindow,
  useNow,
  windowLabels,
  windowStyles,
} from './assignment/assignmentInfo.js'

const deadlineFormatter = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
})
const PAGE_SIZE = 10
const TODO_LIMIT = 5

// Which assignments the list shows, by the state of their submission window.
const filters = [
  { value: 'all', label: 'Semua' },
  { value: 'open', label: 'Aktif' },
  { value: 'late', label: 'Masa terlambat' },
  { value: 'closed', label: 'Ditutup' },
]

// What the student's submissions say about each assignment, one request per assignment, asked once
// (FR-09). `undefined` is "not here yet", 'failed' is a request that did not work.
function useSummaries(assignments) {
  const [summaries, setSummaries] = useState({})
  const requested = useRef(new Set())
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    for (const assignment of assignments) {
      if (requested.current.has(assignment.id)) {
        continue
      }
      requested.current.add(assignment.id)
      getSubmissionHistory({ page: 1, pageSize: 50, assignmentId: assignment.id })
        .then((result) => {
          if (mounted.current) {
            setSummaries((current) => ({
              ...current,
              [assignment.id]: summarizeSubmissions(result.items, assignment.questionCount),
            }))
          }
        })
        .catch(() => {
          if (mounted.current) {
            setSummaries((current) => ({ ...current, [assignment.id]: 'failed' }))
          }
        })
    }
  }, [assignments])

  return summaries
}

function LatestSubmission({ summary }) {
  if (summary === undefined) {
    return <Skeleton className="h-6 w-20" />
  }
  if (summary === 'failed') {
    return <span className="text-muted">Status tidak tersedia</span>
  }
  if (!summary.latest) {
    return <span className="text-muted">Belum mengumpulkan</span>
  }
  const { status } = summary.latest
  return (
    <StatusBadge
      className={submissionStatusStyles[status]}
      label={submissionStatusLabels[status]}
      status={status}
    />
  )
}

// The grade of the assignment: the best grade of each question added up, and how many questions it
// covers while some have none yet.
function Grade({ summary }) {
  if (summary === undefined) {
    return <Skeleton className="h-5 w-16" />
  }
  if (summary === 'failed' || summary.answered === 0) {
    return <span className="text-muted">{summary === 'failed' ? 'Tidak tersedia' : 'Belum ada nilai'}</span>
  }
  return (
    <span className="block">
      <span className="inline-flex items-center gap-2 font-medium tabular-nums">
        {summary.earned} / {summary.max}
        <ScoreMeter max={summary.max} total={summary.earned} />
      </span>
      {summary.answered < summary.questions && (
        <span className="block text-xs text-muted">
          {summary.answered} dari {summary.questions} soal
        </span>
      )}
    </span>
  )
}

function WindowPill({ windowState }) {
  return (
    <span className={cx('w-fit rounded-md px-2 py-0.5 text-xs font-medium', windowStyles[windowState])}>
      {windowLabels[windowState]}
    </span>
  )
}

// The few assignments that ask something of the student now: open or in the late period, and not yet
// fully graded, soonest deadline first.
function TodoPanel({ items, summaries, now }) {
  const candidates = items.filter((entry) => submissionWindow(entry.assignment, now) !== 'closed')
  const pending = candidates.some((entry) => summaries[entry.assignment.id] === undefined)
  const todo = candidates
    .filter((entry) =>
      needsWork(submissionWindow(entry.assignment, now), summaries[entry.assignment.id]),
    )
    .sort((a, b) => byDeadline(a.assignment, b.assignment))
    .slice(0, TODO_LIMIT)

  if (!pending && candidates.length === 0) {
    return null
  }
  return (
    <Panel aria-labelledby="todo-title" className="p-4 sm:p-5">
      <h2 className="text-base font-semibold" id="todo-title">
        Perlu dikerjakan
      </h2>
      {pending ? (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : todo.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Semua assignment yang masih dibuka sudah selesai.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {todo.map(({ assignment, course }) => {
            const windowState = submissionWindow(assignment, now)
            return (
              <li
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
                key={assignment.id}
              >
                <div className="min-w-0">
                  <Link
                    className="font-medium break-words text-link hover:underline"
                    to={`/assignments/${encodeURIComponent(assignment.id)}`}
                  >
                    {assignment.title}
                  </Link>
                  <span className="block text-xs text-muted">{course.code}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm max-sm:w-full">
                  {assignment.deadlineAt && (
                    <span className="text-muted">
                      Deadline{' '}
                      <DeadlineTime formatter={deadlineFormatter} value={assignment.deadlineAt} />
                    </span>
                  )}
                  {windowState !== 'open' && <WindowPill windowState={windowState} />}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

function FilterBar({ value, onChange }) {
  return (
    <div aria-label="Filter assignment" className="flex flex-wrap gap-1.5" role="group">
      {filters.map((filter) => (
        <button
          aria-pressed={value === filter.value}
          className={cx(
            'min-h-9 rounded-full border px-3 text-sm font-medium transition-colors',
            value === filter.value
              ? 'border-primary bg-primary text-on-primary'
              : 'border-line-strong text-muted hover:bg-raised hover:text-ink',
          )}
          key={filter.value}
          onClick={() => onChange(filter.value)}
          type="button"
        >
          {filter.label}
        </button>
      ))}
    </div>
  )
}

function Pager({ label, page, hasNext, onChange }) {
  return (
    <nav aria-label={label} className="mt-4 flex items-center justify-between gap-3">
      <button
        className="rounded-md border border-line-strong px-3 py-2 text-sm disabled:opacity-50"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        type="button"
      >
        Sebelumnya
      </button>
      <span className="text-sm text-muted">Halaman {page}</span>
      <button
        className="rounded-md border border-line-strong px-3 py-2 text-sm disabled:opacity-50"
        disabled={!hasNext}
        onClick={() => onChange(page + 1)}
        type="button"
      >
        Berikutnya
      </button>
    </nav>
  )
}

// The rows of one Course. Below 640 px a row is two lines (the title with the window, then the rest) and
// the header row is hidden; the table elements stay, so a screen reader still reads a table.
function AssignmentTable({ group, items, summaries, now }) {
  return (
    <div className="mt-3">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Assignment pada {group.course.name}</caption>
        <thead className="max-sm:sr-only">
          <tr className="border-b border-line-strong text-muted">
            <th className="py-2 pr-3 font-medium" scope="col">Assignment</th>
            <th className="py-2 pr-3 font-medium" scope="col">Deadline (WIB)</th>
            <th className="hidden py-2 pr-3 font-medium lg:table-cell" scope="col">
              Batas terlambat (WIB)
            </th>
            <th className="py-2 pr-3 font-medium" scope="col">Submission terakhir</th>
            <th className="py-2 font-medium" scope="col">Nilai</th>
          </tr>
        </thead>
        <tbody>
          {items.map((assignment) => {
            const windowState = submissionWindow(assignment, now)
            const summary = summaries[assignment.id]
            return (
              <tr
                className="border-b border-line max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-1 max-sm:py-3 sm:align-middle"
                key={assignment.id}
              >
                <td className="py-3 pr-3 max-sm:col-span-2 max-sm:py-0">
                  <Link
                    className="inline-flex min-h-11 items-center font-medium break-words text-link hover:underline max-sm:min-h-0"
                    to={`/assignments/${encodeURIComponent(assignment.id)}`}
                  >
                    {assignment.title}
                  </Link>
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                    <KindBadge assignment={assignment} />
                    {assignment.questionCount > 1 && (
                      <span className="text-xs text-muted">{assignment.questionCount} soal</span>
                    )}
                  </span>
                </td>
                <td className="py-3 pr-3 max-sm:py-0">
                  <DeadlineTime formatter={deadlineFormatter} value={assignment.deadlineAt} />
                  {windowState !== 'open' && (
                    <span className="mt-1 flex">
                      <WindowPill windowState={windowState} />
                    </span>
                  )}
                </td>
                <td className="hidden py-3 pr-3 lg:table-cell">
                  {assignment.lateUntilAt && (
                    <DeadlineTime formatter={deadlineFormatter} value={assignment.lateUntilAt} />
                  )}
                </td>
                <td className="py-3 pr-3 max-sm:py-0">
                  <LatestSubmission summary={summary} />
                </td>
                <td className="py-3 max-sm:col-span-2 max-sm:py-0">
                  <Grade summary={summary} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// Students: what to do now, then every Course they follow with its assignments, their deadlines, the
// latest submission and the grade so far. The statement, the editor and the submissions live on the
// page of each assignment. Lecturers and administrators have their own home and are sent there.
function AssignmentsPage() {
  const { user } = useAuth()
  const now = useNow()
  const [courseGroups, setCourseGroups] = useState([])
  const [coursePage, setCoursePage] = useState({
    items: [],
    page: 1,
    page_size: PAGE_SIZE,
    has_next: false,
  })
  const [coursePageNumber, setCoursePageNumber] = useState(1)
  const [filter, setFilter] = useState('all')
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const isStudent = user.role === 'mahasiswa'

  useEffect(() => {
    if (!isStudent) {
      return undefined
    }
    let isCurrent = true

    async function loadCourses() {
      try {
        const result = await getCoursesPage({ page: coursePageNumber, pageSize: PAGE_SIZE })
        const groups = await Promise.all(
          result.items.map(async (course) => {
            const assignmentPage = await getCourseAssignmentsPage(course.id, {
              page: 1,
              pageSize: PAGE_SIZE,
            })
            return { course, ...assignmentPage }
          }),
        )
        if (isCurrent) {
          setCoursePage(result)
          setCourseGroups(groups)
        }
      } catch (error) {
        if (isCurrent) {
          setLoadError(error.message)
        }
      } finally {
        if (isCurrent) {
          setIsLoading(false)
        }
      }
    }

    loadCourses()
    return () => {
      isCurrent = false
    }
  }, [coursePageNumber, isStudent])

  const flat = useMemo(
    () =>
      courseGroups.flatMap((group) =>
        group.items.map((assignment) => ({ assignment, course: group.course })),
      ),
    [courseGroups],
  )
  const assignments = useMemo(() => flat.map((entry) => entry.assignment), [flat])
  const summaries = useSummaries(assignments)

  if (!isStudent) {
    return <Navigate replace to={homeFor(user.role)} />
  }

  async function changeAssignmentPage(courseId, page) {
    try {
      const result = await getCourseAssignmentsPage(courseId, { page, pageSize: PAGE_SIZE })
      setCourseGroups((current) =>
        current.map((group) =>
          String(group.course.id) === String(courseId) ? { ...group, ...result } : group,
        ),
      )
    } catch (error) {
      setLoadError(error.message)
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <PageHeader
        actions={!isLoading && courseGroups.length > 0 && <FilterBar onChange={setFilter} value={filter} />}
        title="Daftar Assignment"
      />
      {isLoading && (
        <div aria-busy="true" className="space-y-3">
          <p className="sr-only" role="status">Memuat assignment...</p>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
      {loadError && (
        <p className="text-danger" role="alert">
          Gagal memuat assignment: {loadError}
        </p>
      )}
      {!isLoading && !loadError && courseGroups.length === 0 && (
        <EmptyState title="Belum ada Course yang diikuti">
          Dosen mendaftarkan mahasiswa ke Course. Hubungi dosen bila Anda seharusnya sudah terdaftar.
        </EmptyState>
      )}
      {courseGroups.length > 0 && <TodoPanel items={flat} now={now} summaries={summaries} />}
      {courseGroups.map((group) => {
        const visible =
          filter === 'all'
            ? group.items
            : group.items.filter((assignment) => submissionWindow(assignment, now) === filter)
        return (
          <Panel
            aria-labelledby={`course-${group.course.id}`}
            className="p-4 sm:p-5"
            key={group.course.id}
          >
            <h2 className="text-lg font-semibold" id={`course-${group.course.id}`}>
              {group.course.code} — {group.course.name}
            </h2>
            {group.items.length === 0 ? (
              <p className="mt-3 text-muted">Belum ada assignment pada Course ini.</p>
            ) : visible.length === 0 ? (
              <p className="mt-3 text-muted">Tidak ada assignment yang cocok dengan filter ini.</p>
            ) : (
              <AssignmentTable group={group} items={visible} now={now} summaries={summaries} />
            )}
            {(group.page > 1 || group.has_next) && (
              <Pager
                hasNext={group.has_next}
                label={`Halaman assignment ${group.course.name}`}
                onChange={(page) => changeAssignmentPage(group.course.id, page)}
                page={group.page}
              />
            )}
          </Panel>
        )
      })}
      {courseGroups.length > 0 && (coursePage.page > 1 || coursePage.has_next) && (
        <Pager
          hasNext={coursePage.has_next}
          label="Halaman daftar Course"
          onChange={setCoursePageNumber}
          page={coursePage.page}
        />
      )}
    </main>
  )
}

export default AssignmentsPage
