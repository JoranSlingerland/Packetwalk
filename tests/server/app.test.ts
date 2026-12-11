import { describe, expect, it, vi } from 'vitest'
import type { ProviderId } from '../../src/core/online/api'
import { createApp } from '../../server/app'
import { providerStatus, type Services } from '../../server/services'

const geoOff = { status: () => ({ id: 'geo' as const, enabled: false, reason: 'No database' }) }

function app({ disabled = [] as ProviderId[], rateLimitPerMinute = 30, allowedEmails = [] as string[] } = {}) {
  const status = providerStatus({ disabled: new Set(disabled), abuseIpdbKey: undefined }, { geo: geoOff })
  const services = {
    status: () => status,
    enabled: new Set(status.providers.filter((p) => p.enabled).map((p) => p.id)),
  } as unknown as Services
  return createApp(services, { rateLimitPerMinute, allowedEmails })
}

/** What a browser sends on the Packetwalk page's own requests. */
const same = { headers: { 'X-Packetwalk': '1' } }

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://x${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...same.headers, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('lookup server routes', () => {
  it('answers only requests from its own page, except health', async () => {
    const a = app()
    const refused = async (headers: Record<string, string>) => {
      const r = await a.request('/api/status', { headers })
      return r.status === 403 && JSON.stringify(await r.json()) === '{"error":"This lookup server only answers the Packetwalk page it is served with"}'
    }
    expect((await a.request('/api/health')).status).toBe(200)
    // Without the page's header: curl, a typed address, another site's page.
    expect(await refused({})).toBe(true)
    expect(await refused({ 'Sec-Fetch-Site': 'same-origin' })).toBe(true)
    // With it, from somewhere the browser says isn't this page.
    for (const site of ['cross-site', 'same-site', 'none']) expect(await refused({ 'X-Packetwalk': '1', 'Sec-Fetch-Site': site })).toBe(true)
    expect((await a.request(post('/api/ip', { ip: '8.8.8.8', providers: ['geo'] }, { 'Sec-Fetch-Site': 'cross-site' }))).status).toBe(403)
    // The page: over HTTPS or localhost the browser adds same-origin; over plain HTTP elsewhere, nothing.
    expect(await refused({ 'X-Packetwalk': '1', 'Sec-Fetch-Site': 'same-origin' })).toBe(false)
    expect((await a.request('/api/status', same)).status).toBe(200)
  })

  it('with an allowlist, needs a signed-in account on it for everything but health', async () => {
    const a = app({ allowedEmails: ['me@example.com'] })
    const as = (user?: string) => ({ headers: { ...same.headers, ...(user ? { 'X-Packetwalk-User': user } : {}) } })
    expect((await a.request('/api/health', same)).status).toBe(200)

    const none = await a.request('/api/status', same)
    expect(none.status).toBe(401)
    expect(await none.json()).toEqual({ error: 'Sign in to use online lookups', signIn: true })
    expect((await a.request(post('/api/ip', { ip: '8.8.8.8', providers: [] }))).status).toBe(401)

    const other = await a.request('/api/status', as('someone@example.org'))
    expect(other.status).toBe(403)
    expect(await other.json()).toEqual({ error: 'someone@example.org may not use online lookups on this server', user: 'someone@example.org' })

    // The proxy may report the address in any case.
    const me = await a.request('/api/status', as('Me@Example.com'))
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({ user: 'me@example.com' })
    expect((await a.request(post('/api/ip', { ip: '8.8.8.8', providers: [] }, { 'X-Packetwalk-User': 'me@example.com' }))).status).toBe(200)
  })

  it('without an allowlist, needs no sign-in, but refuses a signed-in account it has no list for', async () => {
    const a = app()
    const r = await a.request('/api/status', same)
    expect(r.status).toBe(200)
    expect(await r.json()).not.toHaveProperty('user')
    // nginx only sends an account when sign-in is on: then a missing list must not mean everyone.
    const signed = await a.request('/api/status', { headers: { ...same.headers, 'X-Packetwalk-User': 'anyone@example.com' } })
    expect(signed.status).toBe(403)
    expect(((await signed.json()) as { error: string }).error).toMatch(/no ALLOWED_EMAILS/)
  })

  it('answers health and status, never cached', async () => {
    const a = app()
    const health = await a.request('/api/health', same)
    expect(health.status).toBe(200)
    expect(await health.json()).toEqual({ ok: true })
    expect(health.headers.get('Cache-Control')).toBe('no-store')

    const status = (await (await a.request('/api/status', same)).json()) as { providers: { id: string; enabled: boolean; reason?: string }[] }
    expect(status.providers.find((p) => p.id === 'dns')?.enabled).toBe(true)
    expect(status.providers.find((p) => p.id === 'geo')).toMatchObject({ enabled: false, reason: 'No database' })
    expect(status.providers.find((p) => p.id === 'abuseipdb')).toMatchObject({ enabled: false, reason: 'No ABUSEIPDB_API_KEY set on the server' })
  })

  it('reports the data and caches behind each lookup', () => {
    const cloud = { status: () => ({ sources: [{ name: 'AWS IP address ranges', version: '1', fetched: '2026-12-05T10:00:00Z' }], ttlHours: 6 }) }
    const { providers } = providerStatus({ disabled: new Set(['rdap']), abuseIpdbKey: 'k' }, { geo: geoOff, cloud, cache: { size: 12 } })
    const byId = Object.fromEntries(providers.map((p) => [p.id, p]))
    expect(byId.cloud).toMatchObject({ enabled: true, ttlHours: 6, sources: [{ name: 'AWS IP address ranges' }] })
    expect(byId.ptr).toMatchObject({ enabled: true, cachedZones: 12 })
    expect(byId.dnsbl).toMatchObject({ enabled: true, cachedZones: 12 })
    expect(byId.dns).toEqual({ id: 'dns', enabled: true })
    expect(byId.rdap).toMatchObject({ enabled: false, reason: 'Turned off on this server' })
    expect(byId.abuseipdb).toEqual({ id: 'abuseipdb', enabled: true })
  })

  it('runs an IP lookup with no providers without touching the network', async () => {
    const r = await app().request(post('/api/ip', { ip: '8.8.8.8', providers: [] }))
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ ip: '8.8.8.8', calls: [] })
  })

  it('refuses bad input with 400 and the reason', async () => {
    const a = app()
    const cases: [Request, string][] = [
      [post('/api/ip', { ip: '10.0.0.1', providers: [] }), 'Only public addresses can be looked up online'],
      [post('/api/dns/trace', { name: 'bad name', type: 'A' }), '"bad name" is not a valid DNS label'],
      [post('/api/dns/trace', '{not json'), 'Malformed JSON in request body'],
      [new Request('http://x/api/ip', { method: 'POST', body: 'ip=8.8.8.8', ...same }), 'Expected an IPv4 or IPv6 address'],
    ]
    for (const [req, message] of cases) {
      const r = await a.request(req)
      expect(r.status).toBe(400)
      expect(await r.json()).toEqual({ error: message })
    }
  })

  it('refuses large bodies', async () => {
    const r = await app().request(post('/api/ip', { ip: '8.8.8.8', providers: ['x'.repeat(5000)] }))
    expect(r.status).toBe(413)
    expect(await r.json()).toEqual({ error: 'Request too large' })
  })

  it('refuses DNS traces when DNS is turned off', async () => {
    const r = await app({ disabled: ['dns'] }).request(post('/api/dns/trace', { name: 'example.com', type: 'A' }))
    expect(r.status).toBe(403)
    expect(await r.json()).toEqual({ error: 'DNS lookups are turned off on this server' })
  })

  it('rate-limits per client and says when to retry', async () => {
    const a = app({ rateLimitPerMinute: 1 })
    const body = { ip: '8.8.8.8', providers: [] }
    expect((await a.request(post('/api/ip', body, { 'X-Real-IP': '203.0.113.1' }))).status).toBe(200)
    const limited = await a.request(post('/api/ip', body, { 'X-Real-IP': '203.0.113.1' }))
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBe('60')
    expect((await a.request(post('/api/ip', body, { 'X-Real-IP': '203.0.113.2' }))).status).toBe(200)
  })

  it('answers 404 for unknown paths and 405 for the wrong method', async () => {
    const a = app()
    const missing = await a.request('/api/nope', same)
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'Not found' })
    const get = await a.request('/api/ip', same)
    expect(get.status).toBe(405)
    expect(await get.json()).toEqual({ error: 'Use POST' })
  })

  it('hides internal errors and does not log the request', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const services = {
      status: (): never => {
        throw new Error('disk on fire')
      },
    }
    const r = await createApp(services as unknown as Services, { rateLimitPerMinute: 30 }).request('/api/status', same)
    expect(r.status).toBe(500)
    expect(await r.json()).toEqual({ error: 'Lookup failed on the server' })
    expect(log).toHaveBeenCalledWith('request failed:', 'disk on fire')
    log.mockRestore()
  })

  it('tells the caller their own address', async () => {
    const a = app()
    const me = async (realIp: string) =>
      (await (await a.request('/api/whoami', { headers: { ...same.headers, 'X-Real-IP': realIp } })).json()) as { ip: string }
    expect(await me('203.0.113.7')).toEqual({ ip: '203.0.113.7' })
    expect(await me('::ffff:198.51.100.2')).toEqual({ ip: '198.51.100.2' })
    expect(await me('2001:db8::1')).toEqual({ ip: '2001:db8::1' })
    expect((await a.request('/api/whoami', same)).status).toBe(500) // no header and no socket in tests
  })

  it('limits port checks much harder than other lookups', async () => {
    const a = app({ rateLimitPerMinute: 100 })
    const body = { host: '192.168.1.1', ports: [22] } // refused by validation, but still counted
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) statuses.push((await a.request(post('/api/ports', body, { 'X-Real-IP': '203.0.113.50' }))).status)
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429])
    // Another client still has its own allowance.
    expect((await a.request(post('/api/ports', body, { 'X-Real-IP': '203.0.113.51' }))).status).toBe(400)
  })
})

describe('service tags route', () => {
  const file = { cloud: 'azure', feeds: [], fetched: '2026-12-07T10:00:00Z', tags: [{ name: 'Storage' }], prefixes: [['198.51.100.0/24', [0]]] }
  const withCloud = (get: () => Promise<unknown>, disabled: ProviderId[] = []) => {
    const status = providerStatus({ disabled: new Set(disabled), abuseIpdbKey: undefined }, { geo: geoOff })
    const services = {
      status: () => status,
      enabled: new Set(status.providers.filter((p) => p.enabled).map((p) => p.id)),
      cloud: { get },
    } as unknown as Services
    return createApp(services, { rateLimitPerMinute: 30 })
  }

  it('sends the Azure list the server holds, with the calls behind it', async () => {
    const r = await withCloud(async () => ({ index: { file } })).request('/api/service-tags', same)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ file, calls: [] })
  })

  it('passes on a failed refresh, and a failed download as 502', async () => {
    const stale = await withCloud(async () => ({ index: { file }, error: "Couldn't refresh: timeout" })).request('/api/service-tags', same)
    expect(await stale.json()).toMatchObject({ error: "Couldn't refresh: timeout" })
    const failed = await withCloud(() => Promise.reject(new Error("Couldn't download the Azure ranges: timeout"))).request('/api/service-tags', same)
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ error: "Couldn't download the Azure ranges: timeout" })
  })

  it('refuses when cloud lookups are off on the server', async () => {
    const r = await withCloud(() => Promise.reject(new Error('not called')), ['cloud']).request('/api/service-tags', same)
    expect(r.status).toBe(403)
  })
})
