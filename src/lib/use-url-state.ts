import { useEffect, useState } from 'react'
import { NavigationType, useLocation, useNavigationType, useSearchParams } from 'react-router'

/**
 * A short input mirrored into the URL so results can be bookmarked. The
 * field keeps its own state: reading it back from the URL lags behind fast
 * typing and drops keystrokes. It only rereads the URL on a real navigation
 * (a link, the command palette, Back or Forward), never on its own
 * replace-updates. Keep pasted data (lists, exports) out of the URL; use
 * plain useState for those.
 */
export function useUrlState(key: string, fallback: string): [string, (value: string) => void] {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigationType = useNavigationType()
  const [value, setValue] = useState(() => params.get(key) ?? fallback)
  const [seen, setSeen] = useState(location.key)
  if (seen !== location.key) {
    setSeen(location.key)
    if (navigationType !== NavigationType.Replace) setValue(params.get(key) ?? fallback)
  }
  const update = (next: string) => {
    setValue(next)
    // From the address bar as it is now, not as it was when this render ran: an update that
    // lands after an await would otherwise put back parameters removed in the meantime.
    const p = new URLSearchParams(window.location.search)
    if (next === fallback) p.delete(key)
    else p.set(key, next)
    setParams(p, { replace: true })
  }
  return [value, update]
}

let requests = 0

/**
 * A request to start something, such as an online lookup: from a link
 * carrying `?<key>=1`, or from `request()` (the user pressed Enter). The flag
 * is taken out of the URL straight away, so a reload or an edit doesn't
 * repeat it. Returns a token that changes with each request, or undefined
 * after `clear()`.
 */
export function useRunRequest(key: string): [token: string | undefined, request: () => void, clear: () => void] {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const flag = params.get(key)
  const [token, setToken] = useState<string>()
  const [seen, setSeen] = useState<string>()
  if (seen !== location.key) {
    setSeen(location.key)
    if (flag === '1') setToken(`url-${location.key}`)
  }
  useEffect(() => {
    if (flag === null) return
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        p.delete(key)
        return p
      },
      { replace: true },
    )
  }, [flag, key, setParams])
  return [token, () => setToken(`run-${++requests}`), () => setToken(undefined)]
}
