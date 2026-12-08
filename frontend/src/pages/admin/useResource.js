import { useCallback, useEffect, useState } from 'react'

// Loads the data of one screen. Each screen has its own result, error and retry, so an endpoint that
// fails never hides another screen: user management (FR-19) must not depend on FR-12, 13 or 14.
// A result remembers the request it answers; until the current request answers, the screen is
// loading and keeps showing the previous data.
export function useResource(load) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState({ load: null, attempt: -1, data: null, error: '' })

  useEffect(() => {
    let active = true
    load()
      .then((data) => {
        if (active) {
          setResult({ load, attempt, data, error: '' })
        }
      })
      .catch((error) => {
        if (active) {
          setResult((current) => ({ ...current, load, attempt, error: error.message }))
        }
      })
    return () => {
      active = false
    }
  }, [load, attempt])

  const setData = useCallback((update) => {
    setResult((current) => ({ ...current, data: update(current.data) }))
  }, [])
  const retry = useCallback(() => setAttempt((current) => current + 1), [])
  const isCurrent = result.load === load && result.attempt === attempt

  return {
    data: result.data,
    error: isCurrent ? result.error : '',
    isLoading: !isCurrent,
    setData,
    retry,
  }
}
