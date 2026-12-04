import { useEffect, useState, useSyncExternalStore } from 'react'
import type { ApiError, StatusResponse } from '@/core/online/api'

// Online lookups are off until the user turns them on. Until then the app
// makes no request at all to /api, not even a status check.

const KEY = 'packetwalk.onlineLookups'
const EVENT = 'packetwalk:online-lookups'

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange) // other tabs
  window.addEventListener(EVENT, onChange) // this tab
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(EVENT, onChange)
  }
}

export function setOnlineLookups(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, 'on')
    else localStorage.removeItem(KEY)
  } catch {
    // storage blocked: the setting lasts for this page only
  }
  window.dispatchEvent(new Event(EVENT))
}

export function useOnlineLookups(): boolean {
  return useSyncExternalStore(subscribe, read, () => false)
}

export class ApiCallError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  if (!read()) throw new ApiCallError('Online lookups are off', 0)
  let res: Response
  try {
    res = await fetch(path, init)
  } catch {
    throw new ApiCallError('Could not reach the lookup server', 0)
  }
  const body = (await res.json().catch(() => undefined)) as T | ApiError | undefined
  if (res.ok && body) return body as T
  const message = (body as ApiError | undefined)?.error
  if (res.status === 503 || res.status === 502 || res.status === 504) throw new ApiCallError(message ?? 'This deployment has no lookup server', res.status)
  throw new ApiCallError(message ?? `Lookup failed (HTTP ${res.status})`, res.status)
}

export const apiPost = <T>(path: string, body: unknown) =>
  call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export type ApiStatus = { state: 'off' } | { state: 'loading' } | { state: 'unavailable'; error: string } | { state: 'ready'; status: StatusResponse }

let statusRequest: Promise<StatusResponse> | undefined

/** Which providers the server offers; asked once, and only while lookups are on. */
export function useApiStatus(): ApiStatus {
  const on = useOnlineLookups()
  const [result, setResult] = useState<ApiStatus>({ state: 'loading' })
  useEffect(() => {
    if (!on) return
    let live = true
    statusRequest ??= call<StatusResponse>('/api/status')
    statusRequest.then(
      (status) => live && setResult({ state: 'ready', status }),
      (e: Error) => {
        statusRequest = undefined // try again next time
        if (live) setResult({ state: 'unavailable', error: e.message })
      },
    )
    return () => {
      live = false
    }
  }, [on])
  return on ? result : { state: 'off' }
}
