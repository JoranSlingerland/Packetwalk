import { zValidator } from '@hono/zod-validator'
import type { HttpBindings } from '@hono/node-server'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { ZodType } from 'zod'
import type { ApiError } from '../src/core/online/api'
import { trace } from './dns/trace'
import { ipLookup } from './ip/lookup'
import { RateLimiter } from './rate-limit'
import { ipRequest, tlsRequest, traceRequest } from './schemas'
import { fetchCertificate } from './tls/certificate'
import type { Services } from './services'

type Env = { Bindings: HttpBindings }

export interface AppOptions {
  /** Lookups per client per minute. */
  rateLimitPerMinute: number
}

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

  const rateLimit: MiddlewareHandler<Env> = async (c, next) => {
    const client = clientAddress(c) ?? 'unknown'
    const wait = limiter.take(client)
    if (wait > 0) {
      c.header('Retry-After', String(wait))
      return error(c, 429, `Too many lookups; try again in ${wait} s`)
    }
    await next()
  }

  const smallBody = bodyLimit({ maxSize: 4096, onError: (c) => error(c, 413, 'Request too large') })

  const OFF_TEXT = { dns: 'DNS lookups are turned off on this server', tls: 'Certificate checks are turned off on this server' } as const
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
    .get('/api/health', (c) => c.json({ ok: true }))
    .get('/api/status', (c) => c.json(services.status(), 200))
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

  // Kept out of the chain above, so the typed client doesn't see them.
  app.all('/api/dns/trace', usePost)
  app.all('/api/ip', usePost)
  app.all('/api/tls', usePost)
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
