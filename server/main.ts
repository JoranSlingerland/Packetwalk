import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { IP_PROVIDERS, type ApiError, type ProviderId, type StatusResponse } from '../src/core/online/api'
import { DelegationCache } from './dns/resolver'
import { InputError, parseQuestion, trace } from './dns/trace'
import { NetworkTransport } from './dns/transport'
import { CloudRanges } from './ip/cloud'
import { GeoDatabase } from './ip/geo'
import { ipLookup, parseIpRequest } from './ip/lookup'
import { RateLimiter } from './rate-limit'

// Packetwalk lookup server. Optional: the web app works without it, and only
// calls it after the user turns online lookups on. It never logs what is
// looked up.

const PORT = Number(process.env.PORT ?? 8787)
const GEO_DB_DIR = process.env.GEO_DB_DIR ?? 'server-data'
const ABUSEIPDB_API_KEY = process.env.ABUSEIPDB_API_KEY || undefined
const RATE_LIMIT = Number(process.env.RATE_LIMIT_PER_MINUTE ?? 30)
// Comma-separated provider ids to switch off, e.g. "rdap,dnsbl".
const DISABLED = new Set(
  (process.env.DISABLED_PROVIDERS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
)

const transport = new NetworkTransport()
const cache = new DelegationCache()
const geo = await GeoDatabase.open(GEO_DB_DIR)
const cloud = new CloudRanges()
const limiter = new RateLimiter(RATE_LIMIT, 60_000)

function status(): StatusResponse {
  const off = (id: ProviderId, reason: string) => ({ id, enabled: false, reason })
  const providers = (['dns', ...IP_PROVIDERS] as ProviderId[]).map((id) => {
    if (DISABLED.has(id)) return off(id, 'Turned off on this server')
    if (id === 'geo') return geo.status()
    if (id === 'abuseipdb' && !ABUSEIPDB_API_KEY) return off(id, 'No ABUSEIPDB_API_KEY set on the server')
    return { id, enabled: true }
  })
  return { providers }
}

const enabled = new Set(
  status()
    .providers.filter((p) => p.enabled)
    .map((p) => p.id),
)

function send(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new InputError('Expected JSON')
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 4096) throw new InputError('Request too large')
  }
  try {
    const v: unknown = JSON.parse(body)
    if (typeof v === 'object' && v && !Array.isArray(v)) return v as Record<string, unknown>
  } catch {
    // fall through
  }
  throw new InputError('Expected a JSON object')
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url ?? '/', 'http://x').pathname
  if (req.method === 'GET' && path === '/api/health') return send(res, 200, { ok: true })
  if (req.method === 'GET' && path === '/api/status') return send(res, 200, status())

  const isTrace = path === '/api/dns/trace'
  const isIp = path === '/api/ip'
  if (!isTrace && !isIp) return send(res, 404, { error: 'Not found' } satisfies ApiError)
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' } satisfies ApiError)

  // nginx sets X-Real-IP; without it (local dev) use the socket address.
  const client = String(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? 'unknown')
  const wait = limiter.take(client)
  if (wait > 0) {
    res.setHeader('Retry-After', String(wait))
    return send(res, 429, { error: `Too many lookups; try again in ${wait} s` } satisfies ApiError)
  }

  const body = await readJson(req)
  if (isTrace) {
    if (!enabled.has('dns')) return send(res, 403, { error: 'DNS lookups are turned off on this server' } satisfies ApiError)
    const q = parseQuestion(body.name, body.type)
    return send(res, 200, await trace(transport, q.name, q.type))
  }
  const { ip, providers } = parseIpRequest(body.ip, body.providers)
  return send(res, 200, await ipLookup(ip, providers, { transport, cache, geo, cloud, abuseIpdbKey: ABUSEIPDB_API_KEY, enabled }))
}

const server = createServer((req, res) => {
  handle(req, res).catch((e: unknown) => {
    if (e instanceof InputError) return send(res, 400, { error: e.message } satisfies ApiError)
    console.error('request failed:', (e as Error).message) // no request content in logs
    if (!res.headersSent) send(res, 500, { error: 'Lookup failed on the server' } satisfies ApiError)
  })
})
server.requestTimeout = 45_000
server.listen(PORT, () => {
  const on = status()
    .providers.map((p) => `${p.id}${p.enabled ? '' : ' (off)'}`)
    .join(', ')
  console.log(`Packetwalk lookup server on :${PORT}; providers: ${on}`)
})

const stop = () => server.close(() => process.exit(0))
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
