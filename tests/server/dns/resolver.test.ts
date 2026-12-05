import { describe, expect, it } from 'vitest'
import type * as packet from 'dns-packet'
import { DelegationCache, isQueryableServer, isUnder, Resolver } from '../../../server/dns/resolver'
import { resolverCalls, trace } from '../../../server/dns/trace'
import type { DnsQuestion, DnsReply, DnsTransport } from '../../../server/dns/transport'

// A fake internet: replies keyed by "server ip|name|type".
type Rr = { name: string; type: string; ttl?: number; data: unknown }
interface FakeReply {
  rcode?: string
  aa?: boolean
  answers?: Rr[]
  authorities?: Rr[]
  additionals?: Rr[]
}

class FakeTransport implements DnsTransport {
  sent: string[] = []
  private table: Map<string, FakeReply | Error>
  constructor(table: Record<string, FakeReply | Error>) {
    this.table = new Map(Object.entries(table))
  }
  async query(ip: string, q: DnsQuestion): Promise<DnsReply> {
    const key = `${ip}|${q.name}|${q.type}`
    this.sent.push(key)
    const r = this.table.get(key)
    if (!r) throw new Error(`unexpected query ${key}`)
    if (r instanceof Error) throw r
    const withTtl = (rs: Rr[] = []) => rs.map((x) => ({ ttl: 300, class: 'IN', ...x })) as packet.Answer[]
    const p = {
      type: 'response',
      id: 1,
      flags: 0,
      flag_aa: r.aa ?? false,
      flag_tc: false,
      questions: [{ name: q.name, type: q.type }],
      answers: withTtl(r.answers),
      authorities: withTtl(r.authorities),
      additionals: withTtl(r.additionals),
    } as unknown as packet.DecodedPacket
    return { packet: p, rcode: r.rcode ?? 'NOERROR', protocol: 'udp', ms: 1 }
  }
}

const ROOT = '198.41.0.4' // a.root-servers.net
const B_ROOT = '170.247.170.2'
const COM = '192.5.6.30'
const NET = '192.55.83.30'
const EXAMPLE = '93.184.216.1'
const CDN = '23.211.133.65'

const comReferral = (_name: string): FakeReply => ({
  authorities: [{ name: 'com', type: 'NS', data: 'a.gtld-servers.net' }],
  additionals: [{ name: 'a.gtld-servers.net', type: 'A', data: COM }],
})
const netReferral: FakeReply = {
  authorities: [{ name: 'net', type: 'NS', data: 'm.gtld-servers.net' }],
  additionals: [{ name: 'm.gtld-servers.net', type: 'A', data: NET }],
}

describe('Resolver', () => {
  it('walks root, TLD and authority, following a CNAME into another zone', async () => {
    const t = new FakeTransport({
      [`${ROOT}|www.example.com|A`]: comReferral('www.example.com'),
      [`${COM}|www.example.com|A`]: {
        authorities: [{ name: 'example.com', type: 'NS', data: 'ns1.example.com' }],
        additionals: [{ name: 'ns1.example.com', type: 'A', data: EXAMPLE }],
      },
      [`${EXAMPLE}|www.example.com|A`]: { aa: true, answers: [{ name: 'www.example.com', type: 'CNAME', ttl: 3600, data: 'edge.cdn.net' }] },
      [`${ROOT}|edge.cdn.net|A`]: netReferral,
      [`${NET}|edge.cdn.net|A`]: {
        authorities: [{ name: 'cdn.net', type: 'NS', data: 'ns.cdn.net' }],
        additionals: [{ name: 'ns.cdn.net', type: 'A', data: CDN }],
      },
      [`${CDN}|edge.cdn.net|A`]: { aa: true, answers: [{ name: 'edge.cdn.net', type: 'A', ttl: 20, data: '203.0.113.7' }] },
    })
    const r = await trace(t, 'www.example.com', 'A')
    expect(r.status).toBe('ok')
    expect(r.chain).toEqual([{ name: 'www.example.com.', target: 'edge.cdn.net.', ttl: 3600 }])
    expect(r.answers).toEqual([{ name: 'edge.cdn.net.', type: 'A', ttl: 20, data: '203.0.113.7' }])
    expect(r.steps.map((s) => [s.zone, s.outcome])).toEqual([
      ['.', 'referral'],
      ['com.', 'referral'],
      ['example.com.', 'cname'],
      ['.', 'referral'],
      ['net.', 'referral'],
      ['cdn.net.', 'answer'],
    ])
    expect(r.steps[1]!.referral).toEqual({ zone: 'example.com.', nameservers: ['ns1.example.com.'], glue: [{ name: 'ns1.example.com.', ip: EXAMPLE }] })
    expect(r.calls).toHaveLength(6)
    expect(r.calls[0]).toMatchObject({ provider: 'dns', host: ROOT, hostName: 'a.root-servers.net.', sent: 'www.example.com. A', ok: true })
  })

  it('starts from a cached delegation, and says so in the calls', async () => {
    const t = new FakeTransport({
      [`${ROOT}|www.example.com|A`]: comReferral('www.example.com'),
      [`${COM}|www.example.com|A`]: {
        authorities: [{ name: 'example.com', type: 'NS', data: 'ns1.example.com' }],
        additionals: [{ name: 'ns1.example.com', type: 'A', data: EXAMPLE }],
      },
      [`${EXAMPLE}|www.example.com|A`]: { aa: true, answers: [{ name: 'www.example.com', type: 'A', ttl: 60, data: '203.0.113.9' }] },
    })
    const cache = new DelegationCache()
    const first = new Resolver(t, cache)
    await first.resolve('www.example.com', 'A')
    expect(first.cachedZones).toEqual([])
    expect(resolverCalls(first, 'ptr').some((c) => c.cached)).toBe(false)

    const second = new Resolver(t, cache)
    const r = await second.resolve('www.example.com', 'A')
    expect(r.status).toBe('ok')
    expect(second.steps.map((s) => s.zone)).toEqual(['example.com.'])
    expect(second.cachedZones).toEqual(['example.com'])
    const calls = resolverCalls(second, 'ptr')
    expect(calls[0]).toMatchObject({ provider: 'ptr', protocol: 'local', cached: true, sent: 'Name servers for example.com.' })
    expect(calls).toHaveLength(2)
  })

  it('reports NXDOMAIN from the authority', async () => {
    const t = new FakeTransport({
      [`${ROOT}|nope.com|A`]: comReferral('nope.com'),
      [`${COM}|nope.com|A`]: { rcode: 'NXDOMAIN', authorities: [{ name: 'com', type: 'SOA', data: {} }] },
    })
    const r = await trace(t, 'nope.com', 'A')
    expect(r.status).toBe('nxdomain')
    expect(r.steps.at(-1)!.outcome).toBe('nxdomain')
  })

  it('reports no data when the name exists without that type', async () => {
    const t = new FakeTransport({
      [`${ROOT}|example.com|AAAA`]: comReferral('example.com'),
      [`${COM}|example.com|AAAA`]: {
        authorities: [{ name: 'example.com', type: 'NS', data: 'ns1.example.com' }],
        additionals: [{ name: 'ns1.example.com', type: 'A', data: EXAMPLE }],
      },
      [`${EXAMPLE}|example.com|AAAA`]: { aa: true, authorities: [{ name: 'example.com', type: 'SOA', data: {} }] },
    })
    expect((await trace(t, 'example.com', 'AAAA')).status).toBe('nodata')
  })

  it('looks up a name server address when the referral has no glue, as a nested step', async () => {
    const t = new FakeTransport({
      [`${ROOT}|shop.example.com|A`]: comReferral('shop.example.com'),
      [`${COM}|shop.example.com|A`]: { authorities: [{ name: 'example.com', type: 'NS', data: 'ns.hoster.net' }] },
      [`${ROOT}|ns.hoster.net|A`]: netReferral,
      [`${NET}|ns.hoster.net|A`]: {
        authorities: [{ name: 'hoster.net', type: 'NS', data: 'ns.hoster.net' }],
        additionals: [{ name: 'ns.hoster.net', type: 'A', data: CDN }],
      },
      [`${CDN}|ns.hoster.net|A`]: { aa: true, answers: [{ name: 'ns.hoster.net', type: 'A', data: EXAMPLE }] },
      [`${EXAMPLE}|shop.example.com|A`]: { aa: true, answers: [{ name: 'shop.example.com', type: 'A', data: '198.51.100.9' }] },
    })
    const r = await trace(t, 'shop.example.com', 'A')
    expect(r.status).toBe('ok')
    const nested = r.steps.filter((s) => s.depth === 1)
    expect(nested).toHaveLength(3)
    expect(nested[0]!.purpose).toMatch(/address of ns\.hoster\.net\. \(the referral had no glue\)/)
    expect(r.steps.at(-1)).toMatchObject({ depth: 0, server: { ip: EXAMPLE, name: 'ns.hoster.net' }, outcome: 'answer' })
  })

  it('tries the next server when one times out', async () => {
    const t = new FakeTransport({
      [`${ROOT}|x.com|A`]: new Error('No reply in 2 s'),
      [`${B_ROOT}|x.com|A`]: comReferral('x.com'),
      [`${COM}|x.com|A`]: { rcode: 'NXDOMAIN' },
    })
    const r = await trace(t, 'x.com', 'A')
    expect(r.status).toBe('nxdomain')
    expect(r.steps[0]).toMatchObject({ outcome: 'error', error: 'No reply in 2 s' })
    expect(r.calls[0]!.ok).toBe(false)
  })

  it('ignores glue outside the sending server’s zone and refuses private addresses', async () => {
    const t = new FakeTransport({
      [`${ROOT}|evil.com|A`]: comReferral('evil.com'),
      [`${COM}|evil.com|A`]: {
        authorities: [{ name: 'evil.com', type: 'NS', data: 'ns.evil.com' }],
        additionals: [{ name: 'ns.evil.com', type: 'A', data: '10.0.0.53' }],
      },
      // The fallback lookup of ns.evil.com's own address comes back private too.
      [`${ROOT}|ns.evil.com|A`]: comReferral('ns.evil.com'),
      [`${COM}|ns.evil.com|A`]: {
        authorities: [{ name: 'evil.com', type: 'NS', data: 'ns.evil.com' }],
        additionals: [{ name: 'ns.evil.com', type: 'A', data: '127.0.0.1' }],
      },
    })
    const r = await trace(t, 'evil.com', 'A')
    expect(r.status).toBe('error')
    expect(t.sent.some((k) => k.startsWith('10.') || k.startsWith('127.'))).toBe(false)
  })

  it('stops at the query budget', async () => {
    const loop: Record<string, FakeReply> = {}
    // Every answer is a CNAME to the next name: a long chain.
    for (let i = 0; i < 20; i++) {
      loop[`${ROOT}|n${i}.com|A`] = comReferral(`n${i}.com`)
      loop[`${COM}|n${i}.com|A`] = { aa: true, answers: [{ name: `n${i}.com`, type: 'CNAME', data: `n${i + 1}.com` }] }
    }
    const r = await new Resolver(new FakeTransport(loop), new DelegationCache(), { maxQueries: 5, maxCnames: 50 }).resolve('n0.com', 'A')
    expect(r.status).toBe('error')
    expect(r.error).toMatch(/after 5 queries/)
  })

  it('detects CNAME loops', async () => {
    const t = new FakeTransport({
      [`${ROOT}|a.com|A`]: comReferral('a.com'),
      [`${COM}|a.com|A`]: { aa: true, answers: [{ name: 'a.com', type: 'CNAME', data: 'b.com' }] },
      [`${COM}|b.com|A`]: { aa: true, answers: [{ name: 'b.com', type: 'CNAME', data: 'a.com' }] },
    })
    const r = await trace(t, 'a.com', 'A')
    expect(r.error).toMatch(/CNAME loop at a\.com\./)
  })
})

describe('helpers', () => {
  it('isUnder', () => {
    expect(isUnder('www.example.com', 'example.com')).toBe(true)
    expect(isUnder('example.com', 'example.com')).toBe(true)
    expect(isUnder('badexample.com', 'example.com')).toBe(false)
    expect(isUnder('anything', '')).toBe(true)
  })

  it('isQueryableServer allows public IPv4 only', () => {
    expect(isQueryableServer('198.41.0.4')).toBe(true)
    expect(isQueryableServer('10.1.2.3')).toBe(false)
    expect(isQueryableServer('127.0.0.1')).toBe(false)
    expect(isQueryableServer('169.254.169.254')).toBe(false)
    expect(isQueryableServer('168.63.129.16')).toBe(false)
    expect(isQueryableServer('2001:500:2::c')).toBe(false)
    expect(isQueryableServer('not an ip')).toBe(false)
  })
})
