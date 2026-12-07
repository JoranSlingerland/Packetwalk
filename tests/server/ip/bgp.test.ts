import { afterEach, describe, expect, it, vi } from 'vitest'
import { bgpLookup, parseNetworkInfo, parseRpki } from '../../../server/ip/bgp'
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
    })
    expect(asked.sort()).toEqual(['as-overview resource=AS3333', 'network-info resource=193.0.6.139', 'rpki-validation resource=3333&prefix=193.0.0.0%2F21'])
    expect(calls.map((c) => [c.provider, c.host, c.sent])).toContainEqual(['bgp', 'stat.ripe.net', 'AS3333 193.0.0.0/21'])
  })

  it('stops after the first call when the address is not announced', async () => {
    const asked = stubRipestat({ 'network-info': () => ({ asns: [], prefix: '' }) })
    expect(await bgpLookup('192.0.2.1', [])).toEqual({ source: 'RIPEstat', announced: false, origins: [] })
    expect(asked).toHaveLength(1)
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
