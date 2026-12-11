import { useEffect, useState, useSyncExternalStore } from 'react'
import { hc, type ClientResponse, type InferRequestType } from 'hono/client'
import type { ApiError } from '@/core/online/api'
// Types only: none of the server's code ends up in the web app.
import type { AppType } from '../../server/app'

// Online lookups are off until the user turns them on. Until then the app
// makes no request at all to /api, not even a status check.

const KEY = 'packetwalk.onlineLookups'
const EVENT = 'packetwalk:online-lookups'

/** Whether online lookups are on, outside React. */
export function onlineLookupsOn(): boolean {
  return read()
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

/** Calls onChange when online lookups are turned on or off, in this tab or another. */
export function subscribeOnlineLookups(onChange: () => void) {
  return subscribe(onChange)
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
  /** The server needs sign-in and there is no session. */
  signIn: boolean
  /** Signed in, but this account may not use the server. */
  user?: string
  constructor(message: string, status: number, extra: { signIn?: boolean; user?: string } = {}) {
    super(message)
    this.status = status
    this.signIn = !!extra.signIn
    this.user = extra.user
  }
}

/** Starts GitHub sign-in and comes back to this page. A full page load: the sign-in proxy answers it, not the app. */
export const signInHref = () => `/oauth2/start?${new URLSearchParams({ rd: window.location.pathname + window.location.search })}`
export const SIGN_OUT_HREF = '/oauth2/sign_out?rd=%2F'

// Paths, request bodies and replies all come from the server's routes, so a
// change on one side that the other doesn't match fails the typecheck.
// The lookup server answers only requests carrying this header (see sameOriginOnly in server/app.ts).
const client = hc<AppType>('/', { headers: { 'X-Packetwalk': '1' } })

/** The body of a route's 200 reply. */
type Ok<R> = R extends ClientResponse<infer T, infer S> ? (S extends 200 ? T : never) : never

async function call<R extends ClientResponse<unknown>>(send: () => Promise<R>): Promise<Ok<R>> {
  if (!read()) throw new ApiCallError('Online lookups are off', 0)
  let res: R
  try {
    res = await send()
  } catch (e) {
    // Stopped by the page (Stop, or leaving it): not a failure to report.
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiCallError('Could not reach the lookup server', 0)
  }
  const body: unknown = await res.json().catch(() => undefined)
  if (res.ok && body) return body as Ok<R>
  const message = (body as ApiError | undefined)?.error
  if (res.status === 401 || (body as ApiError | undefined)?.user) {
    const b = body as ApiError | undefined
    throw new ApiCallError(message ?? 'Sign in to use online lookups', res.status, { signIn: res.status === 401, user: b?.user })
  }
  if (res.status === 503 || res.status === 502 || res.status === 504) throw new ApiCallError(message ?? 'This deployment has no lookup server', res.status)
  throw new ApiCallError(message ?? `Lookup failed (HTTP ${res.status})`, res.status)
}

export type TraceRequest = InferRequestType<typeof client.api.dns.trace.$post>['json']
export type IpRequest = InferRequestType<typeof client.api.ip.$post>['json']
export type TlsRequest = InferRequestType<typeof client.api.tls.$post>['json']
export type PortsRequest = InferRequestType<typeof client.api.ports.$post>['json']

/** The lookup server's routes. Each call checks that online lookups are on first. */
export const api = {
  status: () => call(() => client.api.status.$get()),
  whoami: () => call(() => client.api.whoami.$get()),
  release: () => call(() => client.api.release.$get()),
  trace: (json: TraceRequest, signal?: AbortSignal) => call(() => client.api.dns.trace.$post({ json }, { init: { signal } })),
  ip: (json: IpRequest, signal?: AbortSignal) => call(() => client.api.ip.$post({ json }, { init: { signal } })),
  tls: (json: TlsRequest, signal?: AbortSignal) => call(() => client.api.tls.$post({ json }, { init: { signal } })),
  tlsProbe: (json: TlsRequest, signal?: AbortSignal) => call(() => client.api.tls.probe.$post({ json }, { init: { signal } })),
  ports: (json: PortsRequest, signal?: AbortSignal) => call(() => client.api.ports.$post({ json }, { init: { signal } })),
  serviceTags: (signal?: AbortSignal) => call(() => client.api['service-tags'].$get(undefined, { init: { signal } })),
}

type StatusResponse = Awaited<ReturnType<typeof api.status>>

export type ApiStatus =
  | { state: 'off' }
  | { state: 'loading' }
  | { state: 'unavailable'; error: string }
  | { state: 'sign-in' }
  | { state: 'refused'; error: string; user?: string }
  | { state: 'ready'; status: StatusResponse }

let statusRequest: Promise<StatusResponse> | undefined

/** Which providers the server offers; asked once, and only while lookups are on. */
export function useApiStatus(): ApiStatus {
  const on = useOnlineLookups()
  const [result, setResult] = useState<ApiStatus>({ state: 'loading' })
  useEffect(() => {
    if (!on) return
    let live = true
    statusRequest ??= api.status()
    statusRequest.then(
      (status) => live && setResult({ state: 'ready', status }),
      (e: Error) => {
        statusRequest = undefined // try again next time
        if (!live) return
        if (e instanceof ApiCallError && e.signIn) setResult({ state: 'sign-in' })
        else if (e instanceof ApiCallError && e.user) setResult({ state: 'refused', error: e.message, user: e.user })
        else setResult({ state: 'unavailable', error: e.message })
      },
    )
    return () => {
      live = false
    }
  }, [on])
  return on ? result : { state: 'off' }
}
