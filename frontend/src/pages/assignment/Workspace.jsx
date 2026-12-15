import { lazy } from 'react'
import { useLocation } from 'react-router-dom'
import SplitPane from '../../components/SplitPane.jsx'
import { useMediaQuery, WIDE } from '../../hooks/useMediaQuery.js'

const ProblemTab = lazy(() => import('./ProblemTab.jsx'))
const SubmitTab = lazy(() => import('./SubmitTab.jsx'))

// Where a student solves the assignment. On a wide screen the problem and the editor sit side by side,
// so nobody reads the statement and then has to remember it on the next tab; on a narrow one they are
// the two views they have always been, one at a time. Both addresses (/assignments/:id and
// /assignments/:id/submit) open this component; the address only decides which view comes first
// when the screen is narrow.
function Workspace() {
  const wide = useMediaQuery(WIDE)
  const { pathname } = useLocation()

  if (!wide) {
    return pathname.endsWith('/submit') ? <SubmitTab /> : <ProblemTab />
  }
  return (
    <div className="mt-6">
      <SplitPane
        end={
          <div className="sticky top-2 max-h-[calc(100dvh-1.5rem)] overflow-y-auto pr-1">
            <SubmitTab />
          </div>
        }
        label="Lebar soal dan editor"
        start={
          <div className="sticky top-2 max-h-[calc(100dvh-1.5rem)] overflow-y-auto pr-1">
            <ProblemTab />
          </div>
        }
      />
    </div>
  )
}

export default Workspace
