import { useId, useRef, useState } from 'react'

const MIN = 30
const MAX = 70
const STEP = 5
const STORAGE_KEY = 'workspace-split'

function clamp(value) {
  return Math.min(MAX, Math.max(MIN, value))
}

function readRatio() {
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY))
    return stored >= MIN && stored <= MAX ? stored : 50
  } catch {
    return 50
  }
}

function storeRatio(value) {
  try {
    localStorage.setItem(STORAGE_KEY, String(value))
  } catch {
    // The split just returns to the middle next time.
  }
}

// Two panes side by side with a divider that can be dragged, or moved with the arrow keys (Home and End
// jump to the limits), the way a window splitter works (WAI-ARIA "separator", WCAG 2.1.1 and 2.5.7: the
// drag has a keyboard equivalent). The split is kept between 30 and 70 percent and remembered.
function SplitPane({ start, end, label }) {
  const id = useId()
  const container = useRef(null)
  const [ratio, setRatio] = useState(readRatio)

  function move(next) {
    const value = clamp(next)
    setRatio(value)
    storeRatio(value)
  }

  function handleKeyDown(event) {
    const keys = {
      ArrowLeft: ratio - STEP,
      ArrowRight: ratio + STEP,
      Home: MIN,
      End: MAX,
    }
    if (event.key in keys) {
      event.preventDefault()
      move(keys[event.key])
    }
  }

  function handlePointerMove(event) {
    const box = container.current.getBoundingClientRect()
    if (box.width > 0) {
      move(((event.clientX - box.left) / box.width) * 100)
    }
  }

  return (
    <div
      className="grid min-w-0 items-start"
      ref={container}
      style={{ gridTemplateColumns: `minmax(0, ${ratio}fr) 1.25rem minmax(0, ${100 - ratio}fr)` }}
    >
      <div id={`${id}-start`} className="min-w-0">{start}</div>
      <div
        aria-controls={`${id}-start`}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemax={MAX}
        aria-valuemin={MIN}
        aria-valuenow={Math.round(ratio)}
        className="group mx-auto flex h-full min-h-24 w-5 cursor-col-resize touch-none justify-center focus-visible:outline-2 focus-visible:outline-link"
        onKeyDown={handleKeyDown}
        onPointerDown={(event) => event.currentTarget.setPointerCapture?.(event.pointerId)}
        onPointerMove={(event) => {
          if (event.buttons === 1) {
            handlePointerMove(event)
          }
        }}
        role="separator"
        tabIndex={0}
      >
        <span className="h-full w-px bg-line group-hover:w-0.5 group-hover:bg-line-strong group-focus-visible:w-0.5 group-focus-visible:bg-link" />
      </div>
      <div className="min-w-0">{end}</div>
    </div>
  )
}

export default SplitPane
