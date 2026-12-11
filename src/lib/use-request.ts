import { useEffect, useRef, useState } from 'react'

export interface RequestState<T> {
  result?: T
  error?: string
  busy: boolean
}

/**
 * One request to the lookup server at a time: a new run replaces the one in flight, Stop drops
 * it, and leaving the page stops it. While a request runs the previous result stays, so the page
 * can show it faded instead of jumping; a failure clears it, Stop keeps it.
 */
export function useRequest<T>() {
  const [state, setState] = useState<RequestState<T>>({ busy: false })
  const current = useRef<AbortController>(undefined)
  useEffect(() => () => current.current?.abort(), [])

  const run = async (send: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> => {
    current.current?.abort()
    const mine = new AbortController()
    current.current = mine
    setState((s) => ({ ...s, busy: true, error: undefined }))
    try {
      const result = await send(mine.signal)
      if (current.current === mine) setState({ busy: false, result })
      return result
    } catch (e) {
      if (current.current === mine && !mine.signal.aborted) setState({ busy: false, error: (e as Error).message })
      return undefined
    } finally {
      if (current.current === mine) current.current = undefined
    }
  }

  const stop = () => {
    current.current?.abort()
    current.current = undefined
    setState((s) => ({ ...s, busy: false }))
  }

  const clear = () => setState((s) => ({ busy: s.busy }))

  return { ...state, run, stop, clear }
}
