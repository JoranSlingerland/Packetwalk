import { describe, expect, it } from 'vitest'
import type { CallRecord, ProviderId } from '../../src/core/online/api'
import { createApp } from '../../server/app'
import { parseRelease, ReleaseCheck, type LatestRelease } from '../../server/releases'
import { providerStatus, type Services } from '../../server/services'

const github = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/JoranSlingerland/Packetwalk/releases/tag/${tag}`,
  published_at: '2026-12-11T21:20:39Z',
  draft: false,
  prerelease: false,
  ...extra,
})

describe('parseRelease', () => {
  it('reads a release', () => {
    expect(parseRelease(github('v1.6.2'))).toEqual({
      version: '1.6.2',
      url: 'https://github.com/JoranSlingerland/Packetwalk/releases/tag/v1.6.2',
      publishedAt: '2026-12-11T21:20:39Z',
    })
    expect(parseRelease(github('2.0.0'))?.version).toBe('2.0.0')
  })

  it('rejects drafts, pre-releases, odd tags and links off GitHub', () => {
    const bad = [
      null,
      'v1.6.2',
      {},
      github('v1.6.2', { draft: true }),
      github('v1.6.2', { prerelease: true }),
      github('v1.6'),
      github('v1.6.2-rc1'),
      github('latest'),
      github('v1.6.2', { html_url: 'https://evil.example/x' }),
      github('v1.6.2', { html_url: undefined }),
    ]
    for (const v of bad) expect(parseRelease(v)).toBeUndefined()
  })
})

describe('ReleaseCheck', () => {
  const release = (version: string): LatestRelease => ({ version, url: `https://github.com/x/releases/tag/v${version}` })

  function setup(answers: (LatestRelease | Error)[]) {
    let now = 1_000_000
    let loads = 0
    const check = new ReleaseCheck({
      ttlMs: 60_000,
      retryMs: 10_000,
      now: () => now,
      load: async (calls: CallRecord[]) => {
        calls.push({ provider: 'releases', host: 'api.github.com', protocol: 'https', sent: 'x', ok: true, ms: 1 })
        const a = answers[loads++]
        if (!a || a instanceof Error) throw a ?? new Error('no more answers')
        return a
      },
    })
    return { check, loads: () => loads, advance: (ms: number) => (now += ms) }
  }

  it('asks once, then answers from memory until the answer is old', async () => {
    const t = setup([release('1.6.2'), release('1.6.3')])
    const first = await t.check.get([])
    expect(first).toMatchObject({ version: '1.6.2' })
    expect(first.calls.map((c) => c.host)).toEqual(['api.github.com'])

    t.advance(59_000)
    const cached = await t.check.get([])
    expect(cached).toMatchObject({ version: '1.6.2' })
    expect(cached.calls).toMatchObject([{ host: 'local', cached: true, ok: true }])
    expect(t.loads()).toBe(1)

    t.advance(2_000)
    expect(await t.check.get([])).toMatchObject({ version: '1.6.3' })
    expect(t.loads()).toBe(2)
    expect(t.check.status()).toEqual({ version: 'v1.6.3' })
  })

  it('keeps the last good answer when GitHub fails, and tries again sooner', async () => {
    const t = setup([release('1.6.2'), new Error('HTTP 403 from api.github.com'), release('1.6.4')])
    await t.check.get([])
    t.advance(61_000)
    expect(await t.check.get([])).toMatchObject({ version: '1.6.2', error: 'HTTP 403 from api.github.com' })
    t.advance(9_000)
    expect(await t.check.get([])).toMatchObject({ version: '1.6.2', error: 'HTTP 403 from api.github.com' })
    expect(t.loads()).toBe(2)
    t.advance(2_000)
    const r = await t.check.get([])
    expect(r).toMatchObject({ version: '1.6.4' })
    expect(r.error).toBeUndefined()
  })

  it('shares one request between pages that ask at the same time', async () => {
    const t = setup([release('1.6.2')])
    const [a, b] = await Promise.all([t.check.get([]), t.check.get([])])
    expect(a.version).toBe('1.6.2')
    expect(b.version).toBe('1.6.2')
    expect(t.loads()).toBe(1)
  })

  it('answers with an error and no version when nothing was ever fetched', async () => {
    const t = setup([new Error('offline')])
    const r = await t.check.get([])
    expect(r.version).toBeUndefined()
    expect(r.error).toBe('offline')
  })
})

describe('/api/release', () => {
  const same = { headers: { 'X-Packetwalk': '1' } }
  const geoOff = { status: () => ({ id: 'geo' as const, enabled: false, reason: 'No database' }) }

  function app(disabled: ProviderId[] = []) {
    const releases = new ReleaseCheck({ load: async () => ({ version: '1.6.2', url: 'https://github.com/x/releases/tag/v1.6.2' }) })
    const status = providerStatus({ disabled: new Set(disabled), abuseIpdbKey: undefined }, { geo: geoOff, releases })
    const services = {
      releases,
      status: () => status,
      enabled: new Set(status.providers.filter((p) => p.enabled).map((p) => p.id)),
    } as unknown as Services
    return createApp(services, { rateLimitPerMinute: 30 })
  }

  it('answers with the latest release', async () => {
    const r = await app().request('/api/release', same)
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ version: '1.6.2', url: 'https://github.com/x/releases/tag/v1.6.2' })
  })

  it('can be turned off, and only answers the page', async () => {
    const off = await app(['releases']).request('/api/release', same)
    expect(off.status).toBe(403)
    expect(await off.json()).toEqual({ error: 'The release check is turned off on this server' })
    expect((await app().request('/api/release')).status).toBe(403)
  })

  it('is listed in the server status', async () => {
    const { providers } = (await (await app().request('/api/status', same)).json()) as { providers: { id: string; enabled: boolean }[] }
    expect(providers.find((p) => p.id === 'releases')).toMatchObject({ enabled: true })
  })
})
