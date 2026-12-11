import { afterEach, describe, expect, it, vi } from 'vitest'
import { bgpLookup, parseHistory, parseNetworkInfo, parseRpki, parseStatus, registryOf, tooWide } from '../../../server/ip/bgp'
import type { CallRecord } from '../../../src/core/online/api'

/** Replies in RIPEstat's shape (checked against the live API on 2026-12-07), keyed by data call. */
function stubRipestat(replies: Record<string, (q: URLSearchParams) => unknown>) {
  const asked: string[] = []
  vi.stubGlobal('fetch', (url: URL) => {
    const call = url.pathname.split('/')[2]!
    asked.push(`${call} ${url.searchParams.toString()}`)
    const data = replies[call]?.(url.searchParams)
    const body = data === undefined ? { status: 'error', messages: [['error', 'bad']] } : { status: 'ok', status_code: 200, data }
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
  })
  return asked
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RIPEstat replies', () => {
  it('reads an announced prefix and its origins, and an address nobody announces', () => {
    expect(parseNetworkInfo({ asns: ['3333'], prefix: '193.0.0.0/21' })).toEqual({ prefix: '193.0.0.0/21', asns: [3333] })
    expect(parseNetworkInfo({ asns: [], prefix: '' })).toEqual({ prefix: undefined, asns: [] })
  })

  it('reads which registry assigned an AS number', () => {
    expect(registryOf({ holder: 'X', block: { desc: 'Assigned by RIPE NCC' } })).toBe('RIPE NCC')
    expect(registryOf({ block: { desc: 'Assigned by ARIN' } })).toBe('ARIN')
    expect(registryOf({ block: { desc: 'Reserved for Private Use (Reference: RFC 6996)' } })).toBeUndefined()
    expect(registryOf(undefined)).toBeUndefined()
  })

  it('reads the RPKI outcome and the ROAs behind it', () => {
    expect(
      parseRpki({
        status: 'invalid_length',
        validating_roas: [{ origin: '15169', prefix: '8.8.8.0/24', validity: 'invalid_length', max_length: 24 }],
      }),
    ).toEqual({ rpki: 'invalid_length', roas: [{ asn: 15169, prefix: '8.8.8.0/24', maxLength: 24 }] })
    expect(parseRpki({ status: 'something-new' }).rpki).toBe('unknown')
  })
})

/** 8.8.8.8's routing history, cut down from the live answer of 2026-12-07. */
const HISTORY_8888 = {
  by_origin: [
    {
      origin: '15169',
      prefixes: [{ prefix: '8.8.8.0/24', timelines: [{ starttime: '2009-09-21T00:00:00', endtime: '2026-12-07T16:00:00', full_peers_seeing: 320 }] }],
    },
    {
      origin: '15964',
      prefixes: [
        {
          prefix: '8.0.0.0/8',
          timelines: [
            { starttime: '2025-10-27T00:00:00', endtime: '2025-11-07T23:59:59', full_peers_seeing: 12 },
            { starttime: '2025-11-08T00:00:00', endtime: '2025-11-19T23:59:59', full_peers_seeing: 11 },
          ],
        },
      ],
    },
    {
      origin: '3356',
      prefixes: [{ prefix: '8.0.0.0/9', timelines: [{ starttime: '2006-01-28T00:00:00', endtime: '2026-12-07T16:00:00', full_peers_seeing: 300 }] }],
    },
    {
      origin: '7132',
      prefixes: [{ prefix: '8.0.0.0/8', timelines: [{ starttime: '2003-03-09T00:00:00', endtime: '2005-07-07T23:59:59', full_peers_seeing: 40 }] }],
    },
  ],
  query_starttime: '2000-08-01T00:00:00',
  query_endtime: '2026-12-07T16:00:00',
}

describe('visibility and history', () => {
  it('reads how many route collector peers see the prefix, for its IP version', () => {
    const status = { visibility: { v4: { ris_peers_seeing: 120, total_ris_peers: 324 }, v6: { ris_peers_seeing: 0, total_ris_peers: 0 } } }
    expect(parseStatus(status, 4)).toEqual({ visibility: { seeing: 120, total: 324 } })
    expect(parseStatus(status, 6)).toEqual({})
  })

  it('turns timelines into one entry per origin and prefix: current first, then most recent, brief ones marked', () => {
    const h = parseHistory(HISTORY_8888)
    expect(h.history!.map((e) => [e.asn, e.prefix, e.firstSeen.slice(0, 10), e.lastSeen.slice(0, 10), e.current, e.brief])).toEqual([
      [15169, '8.8.8.0/24', '2009-09-21', '2026-12-07', true, false],
      [3356, '8.0.0.0/9', '2006-01-28', '2026-12-07', true, false],
      [15964, '8.0.0.0/8', '2025-10-27', '2025-11-19', false, true],
      [7132, '8.0.0.0/8', '2003-03-09', '2005-07-07', false, false],
    ])
    expect(h).toMatchObject({ moreHistory: 0, historySince: '2000-08-01T00:00:00', historyUntil: '2026-12-07T16:00:00' })
  })

  it('marks announcements wider than any allocation as leaks and puts them last', () => {
    // 145.219.32.10's history as RIPEstat gave it on 2026-12-07.
    const h = parseHistory({
      by_origin: [
        { origin: '7029', prefixes: [{ prefix: '128.0.0.0/3', timelines: [{ starttime: '2019-06-13T00:00:00', endtime: '2019-06-24T23:59:59' }] }] },
        { origin: '1103', prefixes: [{ prefix: '145.192.0.0/11', timelines: [{ starttime: '2000-08-15T00:00:00', endtime: '2002-06-05T23:59:59' }] }] },
        { origin: '3352', prefixes: [{ prefix: '144.0.0.0/7', timelines: [{ starttime: '2007-08-15T00:00:00', endtime: '2007-08-26T23:59:59' }] }] },
        { origin: '8075', prefixes: [{ prefix: '145.219.32.0/24', timelines: [{ starttime: '2025-08-28T00:00:00', endtime: '2026-12-07T16:00:00' }] }] },
      ],
      query_endtime: '2026-12-07T16:00:00',
    })
    expect(h.history!.map((e) => [e.prefix, e.current, e.wide])).toEqual([
      ['145.219.32.0/24', true, false],
      ['145.192.0.0/11', false, false],
      ['128.0.0.0/3', false, true],
      ['144.0.0.0/7', false, true],
    ])
  })

  it('draws the line at /8 for IPv4 and /16 for IPv6', () => {
    expect([tooWide('8.0.0.0/8'), tooWide('8.0.0.0/7'), tooWide('2001::/16'), tooWide('2000::/12')]).toEqual([false, true, false, true])
  })

  it('keeps the 15 most recent entries and counts the rest', () => {
    const by_origin = Array.from({ length: 20 }, (_, i) => ({
      origin: String(64500 + i),
      prefixes: [{ prefix: '198.51.100.0/24', timelines: [{ starttime: `20${10 + i}-01-01T00:00:00`, endtime: `20${10 + i}-06-01T00:00:00` }] }],
    }))
    const h = parseHistory({ by_origin, query_endtime: '2026-12-07T16:00:00' })
    expect(h.history).toHaveLength(15)
    expect(h.history![0]!.asn).toBe(64519)
    expect(h.moreHistory).toBe(5)
  })
})

describe('bgpLookup', () => {
  it('finds the prefix, then each origin with its holder and RPKI validity', async () => {
    const asked = stubRipestat({
      'network-info': () => ({ asns: ['3333'], prefix: '193.0.0.0/21' }),
      'as-overview': () => ({
        type: 'as',
        resource: '3333',
        holder: 'RIPE-NCC-AS Reseaux IP Europeens Network Coordination Centre (RIPE NCC)',
        announced: true,
      }),
      'rpki-validation': (q) => ({
        resource: q.get('resource'),
        prefix: q.get('prefix'),
        validating_roas: [{ origin: '3333', prefix: '193.0.0.0/21', validity: 'valid', max_length: 21 }],
        status: 'valid',
        validator: 'routinator',
      }),
      'routing-status': () => ({ visibility: { v4: { ris_peers_seeing: 324, total_ris_peers: 324 }, v6: { ris_peers_seeing: 0, total_ris_peers: 0 } } }),
      'routing-history': () => ({
        by_origin: [
          { origin: '3333', prefixes: [{ prefix: '193.0.0.0/21', timelines: [{ starttime: '2000-10-26T00:00:00', endtime: '2026-12-07T16:00:00' }] }] },
        ],
        query_starttime: '2000-08-01T00:00:00',
        query_endtime: '2026-12-07T16:00:00',
      }),
    })
    const calls: CallRecord[] = []
    const r = await bgpLookup('193.0.6.139', calls)
    expect(r).toEqual({
      source: 'RIPEstat',
      announced: true,
      prefix: '193.0.0.0/21',
      origins: [
        {
          asn: 3333,
          holder: 'RIPE-NCC-AS Reseaux IP Europeens Network Coordination Centre (RIPE NCC)',
          rpki: 'valid',
          roas: [{ asn: 3333, prefix: '193.0.0.0/21', maxLength: 21 }],
        },
      ],
      moreOrigins: 0,
      visibility: { seeing: 324, total: 324 },
      history: [
        { asn: 3333, prefix: '193.0.0.0/21', firstSeen: '2000-10-26T00:00:00', lastSeen: '2026-12-07T16:00:00', current: true, brief: false, wide: false },
      ],
      moreHistory: 0,
      historySince: '2000-08-01T00:00:00',
      historyUntil: '2026-12-07T16:00:00',
    })
    expect(asked.sort()).toEqual([
      'as-overview resource=AS3333',
      'network-info resource=193.0.6.139',
      'routing-history resource=193.0.6.139',
      'routing-status resource=193.0.0.0%2F21',
      'rpki-validation resource=3333&prefix=193.0.0.0%2F21',
    ])
    expect(calls.map((c) => [c.provider, c.host, c.sent])).toContainEqual(['bgp', 'stat.ripe.net', 'AS3333 193.0.0.0/21'])
  })

  it('for an address nobody announces, asks only for its history: when it was last announced, and by whom', async () => {
    const asked = stubRipestat({ 'network-info': () => ({ asns: [], prefix: '' }), 'routing-history': () => HISTORY_8888 })
    const r = await bgpLookup('8.8.8.8', [])
    expect(r).toMatchObject({ announced: false, origins: [] })
    expect(r.history![0]).toMatchObject({ asn: 15169, current: true })
    expect(new Set(asked.map((a) => a.split(' ')[0]))).toEqual(new Set(['network-info', 'routing-history']))
  })

  it('keeps the routing result when the visibility and history calls fail', async () => {
    stubRipestat({
      'network-info': () => ({ asns: ['3333'], prefix: '193.0.0.0/21' }),
      'as-overview': () => ({ holder: 'RIPE-NCC-AS' }),
      'rpki-validation': () => ({ status: 'valid', validating_roas: [] }),
    })
    const r = await bgpLookup('193.0.6.139', [])
    expect(r).toMatchObject({ announced: true, prefix: '193.0.0.0/21', historyError: 'RIPEstat routing-status answered "error"' })
    expect(r.origins[0]!.rpki).toBe('valid')
    expect(r.history).toBeUndefined()
  })

  it('keeps the origin when its RPKI check or holder lookup fails', async () => {
    stubRipestat({ 'network-info': () => ({ asns: ['64496', '64497'], prefix: '198.51.100.0/24' }) })
    const r = await bgpLookup('198.51.100.7', [])
    expect(r.origins.map((o) => [o.asn, o.holder, o.rpki])).toEqual([
      [64496, undefined, 'error'],
      [64497, undefined, 'error'],
    ])
  })

  it('looks up at most four origins and counts the rest', async () => {
    stubRipestat({
      'network-info': () => ({ asns: ['1', '2', '3', '4', '5', '6'], prefix: '198.51.100.0/24' }),
      'as-overview': () => ({ holder: '' }),
      'rpki-validation': () => ({ status: 'unknown', validating_roas: [] }),
    })
    const r = await bgpLookup('198.51.100.7', [])
    expect(r.origins).toHaveLength(4)
    expect(r.moreOrigins).toBe(2)
  })

  it('asks for the RPKI check a second time when the first try fails', async () => {
    let tries = 0
    const asked = stubRipestat({
      'network-info': () => ({ asns: ['3333'], prefix: '193.0.0.0/21' }),
      'as-overview': () => ({ holder: 'RIPE-NCC-AS' }),
      'rpki-validation': () => (++tries === 1 ? undefined : { status: 'valid', validating_roas: [] }),
    })
    expect((await bgpLookup('193.0.6.139', [])).origins[0]!.rpki).toBe('valid')
    expect(asked.filter((a) => a.startsWith('rpki-validation'))).toHaveLength(2)
  })

  it('fails when the first call fails', async () => {
    stubRipestat({})
    await expect(bgpLookup('198.51.100.7', [])).rejects.toThrow('RIPEstat network-info answered "error"')
  })
})
