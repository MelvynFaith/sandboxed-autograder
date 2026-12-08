import { useCallback, useRef, useState } from 'react'
import { getAssignments } from '../../api/assignments.js'
import { getCourseAssignmentsPage, getCourses } from '../../api/courses.js'

const STALE_MS = 60_000
const MAX_COURSES = 30
const empty = { assignments: [], courses: [] }

// A student's assignments, or for staff the Courses and the assignments of each (the API lists
// assignments per Course for them). Both are small lists, so the palette searches them in the browser.
async function load(role) {
  if (role === 'mahasiswa') {
    return { data: { assignments: await getAssignments(), courses: [] }, failed: false }
  }
  const courses = await getCourses()
  const pages = await Promise.allSettled(
    courses.slice(0, MAX_COURSES).map((course) => getCourseAssignmentsPage(course.id, { pageSize: 50 })),
  )
  return {
    data: {
      assignments: pages.flatMap((page) => (page.status === 'fulfilled' ? page.value.items : [])),
      courses,
    },
    failed: pages.some((page) => page.status === 'rejected'),
  }
}

// What the palette searches besides the pages. It loads when the palette opens, not before (most
// page views never open it), and again when what it holds is older than a minute. A failure leaves
// the pages and settings usable and is reported as a note, not as an error screen.
export function usePaletteData(role) {
  const [state, setState] = useState({ data: empty, status: 'idle' })
  const loadedAt = useRef(0)
  const running = useRef(false)

  const refresh = useCallback(() => {
    if (running.current || Date.now() - loadedAt.current < STALE_MS) {
      return
    }
    running.current = true
    setState((current) => ({ ...current, status: 'loading' }))
    load(role)
      .then(({ data, failed }) => {
        loadedAt.current = failed ? 0 : Date.now()
        setState({ data, status: failed ? 'partial' : 'ready' })
      })
      .catch(() => {
        loadedAt.current = 0
        setState((current) => ({ ...current, status: 'error' }))
      })
      .finally(() => {
        running.current = false
      })
  }, [role])

  return { ...state, refresh }
}
