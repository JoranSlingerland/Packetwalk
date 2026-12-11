import { zValidator } from '@hono/zod-validator'
import type { HttpBindings } from '@hono/node-server'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { ZodType } from 'zod'
import type { ApiError, CallRecord, ServiceTagsResponse } from '../src/core/online/api'
import { trace } from './dns/trace'
import { ipLookup } from './ip/lookup'
import { RateLimiter } from './rate-limit'
import { checkPorts } from './ports/check'
import { ipRequest, portsRequest, tlsRequest, traceRequest } from './schemas'
import { fetchCertificate } from './tls/certificate'
import { probeTls } from './tls/probe'
import type { Services } from './services'

type Env = { Bindings: HttpBindings }

export interface AppOptions {
  /** Lookups per client per minute. */
  rateLimitPerMinute: number
  /** Port checks per client per minute, on top of the general limit. Default 5. */
  portChecksPerMinute?: number
  /** Emails that may use the server, as the sign-in proxy reports them; empty or left out: no sign-in. */
  allowedEmails?: string[]
}

/** Port checks across all clients per minute, and per target address. */
const PORT_CHECKS_SERVER_PER_MINUTE = 60
const PORT_CHECKS_PER_TARGET_PER_MINUTE = 3

/** The caller's address: nginx sets X-Real-IP; without it (local dev) the socket address. IPv4-mapped IPv6 becomes plain IPv4. */
export function clientAddress(c: Context<Env>): string | undefined {
  const raw = c.req.header('x-real-ip') ?? c.env?.incoming?.socket.remoteAddress
  return (
    raw
      ?.trim()
      .replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '')
      .replace(/%.*$/, '') || undefined
  )
}

/** The header the Packetwalk page sends on every call to this server. */
export const PAGE_HEADER = 'X-Packetwalk'

/**
 * Only the Packetwalk page served alongside this server may call it.
 *
 * - The page sends X-Packetwalk on every call. Another site's page can't: a
 *   custom header needs a CORS preflight, and this server allows none.
 * - Browsers also mark requests with Sec-Fetch-Site (over HTTPS and on
 *   localhost), which a page can't change. When it is there, it must say
 *   same-origin.
 *
 * Scripts and curl can send both headers, so this keeps out other sites and
 * casual direct use, not a determined caller; the rate limits and the
 * public-targets-only rule still apply to everyone. Health stays open for the
 * container's health check.
 */
export const sameOriginOnly: MiddlewareHandler = async (c, next) => {
  const site = c.req.header('Sec-Fetch-Site')
  if (c.req.path !== '/api/health' && (!c.req.header(PAGE_HEADER) || (site !== undefined && site !== 'same-origin'))) {
    return c.json({ error: 'This lookup server only answers the Packetwalk page it is served with' } satisfies ApiError, 403)
  }
  await next()
}

/**
 * The signed-in account, set by nginx from the sign-in proxy's answer (oauth2-proxy's
 * X-Auth-Request-Email). nginx always sets or clears it, so a caller can't supply its own; this
 * server is only reachable through nginx.
 */
export const USER_HEADER = 'X-Packetwalk-User'

/**
 * With an allowlist, every route but health needs a signed-in account on it: no account is 401
 * (the page offers sign-in), an account not on the list is 403. Without one, requests with no
 * account pass as before; one that arrives with an account means nginx has sign-in on, and
 * with no list to check it against it is refused, so a missing ALLOWED_EMAILS never lets every
 * GitHub account in.
 */
export const signedIn =
  (allowed: string[]): MiddlewareHandler =>
  async (c, next) => {
    if (c.req.path === '/api/health') return next()
    const user = c.req.header(USER_HEADER)?.trim().toLowerCase()
    if (!allowed.length) {
      if (user) return c.json({ error: 'Sign-in is on, but the lookup server has no ALLOWED_EMAILS: nobody may use it yet', user } satisfies ApiError, 403)
      return next()
    }
    if (!user) return c.json({ error: 'Sign in to use online lookups', signIn: true } satisfies ApiError, 401)
    if (!allowed.includes(user)) return c.json({ error: `${user} may not use online lookups on this server`, user } satisfies ApiError, 403)
    await next()
  }

const error = <S extends ContentfulStatusCode>(c: Context, status: S, message: string) => c.json({ error: message } satisfies ApiError, status)

/** Validates a JSON body; the first problem becomes the error message. */
const json = <T extends ZodType>(schema: T) =>
  zValidator('json', schema, (r, c) => {
    if (!r.success) return error(c, 400, r.error.issues[0]?.message ?? 'Invalid request')
  })

/**
 * The Packetwalk lookup server's routes. Optional: the web app works without
 * it, and only calls it after the user turns online lookups on. Nothing that
 * is looked up gets logged.
 */
export function createApp(services: Services, options: AppOptions) {
  const limiter = new RateLimiter(options.rateLimitPerMinute, 60_000)
  // Port checks are what a scanner would abuse, so they are limited per client, per target and server-wide.
  const portLimiter = new RateLimiter(options.portChecksPerMinute ?? 5, 60_000)
  const portServerLimiter = new RateLimiter(PORT_CHECKS_SERVER_PER_MINUTE, 60_000)
  const portTargetLimiter = new RateLimiter(PORT_CHECKS_PER_TARGET_PER_MINUTE, 60_000)

  const rateLimit: MiddlewareHandler<Env> = async (c, next) => {
    const client = clientAddress(c) ?? 'unknown'
    const wait = limiter.take(client)
    if (wait > 0) {
      c.header('Retry-After', String(wait))
      return error(c, 429, `Too many lookups; try again in ${wait} s`)
    }
    await next()
  }

  const portLimit: MiddlewareHandler<Env> = async (c, next) => {
    const wait = portLimiter.take(clientAddress(c) ?? 'unknown') || portServerLimiter.take('all')
    if (wait > 0) {
      c.header('Retry-After', String(wait))
      return error(c, 429, `Too many port checks; try again in ${wait} s`)
    }
    await next()
  }

  const smallBody = bodyLimit({ maxSize: 4096, onError: (c) => error(c, 413, 'Request too large') })

  const OFF_TEXT = {
    dns: 'DNS lookups are turned off on this server',
    tls: 'Certificate checks are turned off on this server',
    ports: 'Port checks are turned off on this server',
    releases: 'The release check is turned off on this server',
  } as const
  const ifEnabled =
    (id: keyof typeof OFF_TEXT): MiddlewareHandler<Env> =>
    async (c, next) => {
      if (!services.enabled.has(id)) return error(c, 403, OFF_TEXT[id])
      await next()
    }

  const usePost = (c: Context) => error(c, 405, 'Use POST')

  const app = new Hono<Env>()
    .use(async (c, next) => {
      await next()
      c.header('Cache-Control', 'no-store')
    })
    .use(sameOriginOnly)
    .use(signedIn(options.allowedEmails ?? []))
    .get('/api/health', (c) => c.json({ ok: true }))
    .get('/api/status', (c) => {
      const user = options.allowedEmails?.length ? c.req.header(USER_HEADER)?.trim().toLowerCase() : undefined
      return c.json({ ...services.status(), ...(user ? { user } : {}) }, 200)
    })
    // The address this request came from. Nothing is contacted and nothing is logged, so it
    // doesn't count against the lookup rate limit.
    .get('/api/whoami', (c) => {
      const ip = clientAddress(c)
      return ip ? c.json({ ip }, 200) : error(c, 500, 'Could not tell your address')
    })
    .post('/api/dns/trace', rateLimit, ifEnabled('dns'), smallBody, json(traceRequest), async (c) => {
      const q = c.req.valid('json')
      return c.json(await trace(services.transport, q.name, q.type), 200)
    })
    .post('/api/ip', rateLimit, smallBody, json(ipRequest), async (c) => {
      const { ip, providers } = c.req.valid('json')
      return c.json(await ipLookup(ip, providers, services), 200)
    })
    .post('/api/tls', rateLimit, ifEnabled('tls'), smallBody, json(tlsRequest), async (c) => {
      const { host, port } = c.req.valid('json')
      return c.json(await fetchCertificate(host, port, services), 200)
    })
    // Which TLS versions and application protocols the site accepts: six handshakes, one request against the rate limit.
    .post('/api/tls/probe', rateLimit, ifEnabled('tls'), smallBody, json(tlsRequest), async (c) => {
      const { host, port } = c.req.valid('json')
      return c.json(await probeTls(host, port, services), 200)
    })
    // The latest Packetwalk release on GitHub, so the page can say when this deployment is behind.
    // Asked at most every 6 hours; in between, the cached answer.
    .get('/api/release', rateLimit, ifEnabled('releases'), async (c) => c.json(await services.releases.get([]), 200))
    // The whole Azure service tags list, from the copy the cloud lookups keep (downloaded on first use).
    .get('/api/service-tags', rateLimit, async (c) => {
      if (!services.enabled.has('cloud')) return error(c, 403, 'Cloud range lookups are turned off on this server')
      const calls: CallRecord[] = []
      try {
        const { index, error: refresh } = await services.cloud.get('azure', calls)
        return c.json({ file: index.file, calls, ...(refresh ? { error: refresh } : {}) } satisfies ServiceTagsResponse, 200)
      } catch (e) {
        return error(c, 502, (e as Error).message)
      }
    })
    .post('/api/ports', rateLimit, portLimit, ifEnabled('ports'), smallBody, json(portsRequest), async (c) => {
      const { host, ports } = c.req.valid('json')
      return c.json(await checkPorts(host, ports, { ...services, allow: (address) => portTargetLimiter.take(address) === 0 }), 200)
    })

  // Kept out of the chain above, so the typed client doesn't see them.
  app.all('/api/dns/trace', usePost)
  app.all('/api/ip', usePost)
  app.all('/api/tls', usePost)
  app.all('/api/tls/probe', usePost)
  app.all('/api/ports', usePost)
  app.notFound((c) => error(c, 404, 'Not found'))
  app.onError((e, c) => {
    if (e instanceof HTTPException) return error(c, e.status, e.message)
    console.error('request failed:', e.message) // no request content in logs
    return error(c, 500, 'Lookup failed on the server')
  })
  return app
}
/** The routes and their request and reply types, for the web app's typed client (src/lib/online.ts). */
export type AppType = ReturnType<typeof createApp>
