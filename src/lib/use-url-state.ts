import { useState } from 'react'
import { useSearchParams } from 'react-router'

/**
 * A short input mirrored into the URL so results can be bookmarked. The
 * field keeps its own state: reading it back from the URL lags behind fast
 * typing and drops keystrokes. Keep pasted data (lists, exports) out of the
 * URL; use plain useState for those.
 */
export function useUrlState(key: string, fallback: string): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams()
  const [value, setValue] = useState(() => params.get(key) ?? fallback)
  const update = (next: string) => {
    setValue(next)
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (next === fallback) p.delete(key)
        else p.set(key, next)
        return p
      },
      { replace: true },
    )
  }
  return [value, update]
}
