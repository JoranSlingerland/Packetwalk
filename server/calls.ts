import type { CallRecord, ProviderId } from '../src/core/online/api'

const MAX_BODY = 512 * 1024
// Generic on purpose: no contact details or deployment URL leave the server.
const USER_AGENT = 'Packetwalk/1.0'

export interface FetchLimits {
  /** Largest reply accepted, in bytes. */
  maxBytes?: number
  /** Return the body as text instead of parsed JSON. */
  text?: boolean
}

/**
 * fetch() that records the call (and every redirect hop) for the page to
 * show, with a timeout and a size cap.
 */
export async function recordedFetch(
  calls: CallRecord[],
  provider: ProviderId,
  url: string,
  sent: string,
  init: RequestInit = {},
  timeoutMs = 6000,
  limits: FetchLimits = {},
): Promise<unknown> {
  const maxBytes = limits.maxBytes ?? MAX_BODY
  let current = new URL(url)
  for (let hop = 0; hop < 5; hop++) {
    const started = performance.now()
    const call: CallRecord = { provider, host: current.host, protocol: 'https', sent, ok: false, ms: 0 }
    calls.push(call)
    try {
      if (current.protocol !== 'https:') throw new Error('Only HTTPS is allowed')
      const headers = new Headers(init.headers)
      headers.set('User-Agent', USER_AGENT)
      const res = await fetch(current, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) })
      call.ms = Math.round(performance.now() - started)
      const location = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && location) {
        call.ok = true
        call.detail = `Redirected to ${new URL(location, current).host}`
        current = new URL(location, current)
        continue
      }
      const text = await res.text()
      if (text.length > maxBytes) throw new Error('Reply too large')
      call.ok = res.ok
      if (!res.ok) {
        call.detail = `HTTP ${res.status}`
        throw new Error(res.status === 404 ? 'Not found' : `HTTP ${res.status} from ${current.host}`)
      }
      return limits.text ? text : JSON.parse(text)
    } catch (e) {
      call.ms ||= Math.round(performance.now() - started)
      call.detail ??= (e as Error).message
      throw e
    }
  }
  throw new Error('Too many redirects')
}
