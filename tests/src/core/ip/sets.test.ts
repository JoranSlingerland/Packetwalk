import { describe, expect, it } from 'vitest'
import {
  addressCount,
  compareLists,
  formatCidr,
  intersect,
  type Cidr,
  formatRange,
  mergeRanges,
  parseCidr,
  parseRange,
  rangeToCidrs,
  splitByPrefix,
  splitIntoCount,
  subtract,
  summarize,
  usableHosts,
  prefixForHosts,
  vlsm,
} from '@/core/ip'

const cidrs = (...s: string[]) => s.map(parseCidr)
const texts = (cs: ReturnType<typeof parseCidr>[]) => cs.map(formatCidr)

describe('rangeToCidrs', () => {
  it.each([
    ['10.0.0.0-10.0.0.255', ['10.0.0.0/24']],
    ['10.0.0.1-10.0.0.6', ['10.0.0.1/32', '10.0.0.2/31', '10.0.0.4/31', '10.0.0.6/32']],
    ['192.168.0.0-192.168.2.255', ['192.168.0.0/23', '192.168.2.0/24']],
    ['0.0.0.0-255.255.255.255', ['0.0.0.0/0']],
    ['255.255.255.255-255.255.255.255', ['255.255.255.255/32']],
    ['2001:db8::-2001:db8::ffff', ['2001:db8::/112']],
    ['::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', ['::/0']],
  ])('%s', (range, expected) => {
    expect(texts(rangeToCidrs(parseRange(range)))).toEqual(expected)
  })

  it('rejects bad ranges', () => {
    expect(() => parseRange('10.0.0.9-10.0.0.1')).toThrow(/after/)
    expect(() => parseRange('10.0.0.1-::1')).toThrow(/mixes/)
    expect(() => parseRange('10.0.0.1')).toThrow('expected "first-last"')
  })
})

describe('summarize', () => {
  it('merges adjacent and nested prefixes into the fewest CIDRs', () => {
    expect(texts(summarize(cidrs('10.0.0.0/24', '10.0.1.0/24', '10.0.2.0/23', '10.0.1.128/25')))).toEqual(['10.0.0.0/22'])
  })

  it('keeps unalignable neighbours apart', () => {
    expect(texts(summarize(cidrs('10.0.1.0/24', '10.0.2.0/24')))).toEqual(['10.0.1.0/24', '10.0.2.0/24'])
  })

  it('keeps versions apart, IPv4 first', () => {
    expect(texts(summarize(cidrs('2001:db8::/33', '10.0.0.0/9', '2001:db8:8000::/33', '10.128.0.0/9')))).toEqual(['10.0.0.0/8', '2001:db8::/32'])
  })

  it('merges ranges that touch', () => {
    expect(mergeRanges([parseRange('10.0.0.0-10.0.0.9'), parseRange('10.0.0.10-10.0.0.20')]).map(formatRange)).toEqual(['10.0.0.0-10.0.0.20'])
  })
})

describe('subtract', () => {
  it('finds the free space', () => {
    expect(texts(subtract(cidrs('10.0.0.0/22'), cidrs('10.0.1.0/24')))).toEqual(['10.0.0.0/24', '10.0.2.0/23'])
  })

  it('handles holes at the edges and outside', () => {
    expect(texts(subtract(cidrs('10.0.0.0/24'), cidrs('10.0.0.0/26', '10.0.0.192/26', '192.168.0.0/16')))).toEqual(['10.0.0.64/26', '10.0.0.128/26'])
  })

  it('returns nothing when everything is taken', () => {
    expect(subtract(cidrs('10.0.0.0/24'), cidrs('10.0.0.0/8'))).toEqual([])
  })
})

describe('split', () => {
  it('splits by prefix', () => {
    const r = splitByPrefix(parseCidr('10.0.0.0/22'), 24)
    expect(r.total).toBe(4n)
    expect(texts(r.subnets)).toEqual(['10.0.0.0/24', '10.0.1.0/24', '10.0.2.0/24', '10.0.3.0/24'])
  })

  it('rounds a count up to a power of two', () => {
    const r = splitIntoCount(parseCidr('10.0.0.0/24'), 5)
    expect(r.newPrefix).toBe(27)
    expect(r.total).toBe(8n)
  })

  it('caps the listing but reports the total', () => {
    const r = splitByPrefix(parseCidr('2001:db8::/48'), 64, 10)
    expect(r.subnets).toHaveLength(10)
    expect(r.total).toBe(65536n)
    expect(formatCidr(r.subnets[9]!)).toBe('2001:db8:0:9::/64')
  })

  it('rejects a prefix outside the parent', () => {
    expect(() => splitByPrefix(parseCidr('10.0.0.0/24'), 23)).toThrow('between /24 and /32')
    expect(() => splitByPrefix(parseCidr('10.0.0.0/24'), 33)).toThrow('between /24 and /32')
  })
})

describe('usable hosts', () => {
  it.each([
    [24, 'classic', 254n],
    [30, 'classic', 2n],
    [31, 'classic', 2n],
    [32, 'classic', 1n],
    [24, 'azure', 251n],
    [29, 'azure', 3n],
    [30, 'azure', 0n],
  ] as const)('/%i %s', (prefix, mode, usable) => {
    expect(usableHosts(4, prefix, mode)).toBe(usable)
  })

  it('finds the smallest fitting prefix', () => {
    expect(prefixForHosts(4, 254n, 'classic')).toBe(24)
    expect(prefixForHosts(4, 255n, 'classic')).toBe(23)
    expect(prefixForHosts(4, 251n, 'azure')).toBe(24)
    expect(prefixForHosts(4, 252n, 'azure')).toBe(23)
    expect(prefixForHosts(4, 1n, 'azure')).toBe(29)
  })
})

describe('vlsm', () => {
  it('places largest first, aligned, and reports the free space', () => {
    const r = vlsm(parseCidr('10.0.0.0/24'), [
      { name: 'small', hosts: 10n },
      { name: 'big', hosts: 100n },
      { name: 'p2p', hosts: 2n },
    ])
    expect(r.allocations.map((a) => [a.name, formatCidr(a.subnet)])).toEqual([
      ['big', '10.0.0.0/25'],
      ['small', '10.0.0.128/28'],
      ['p2p', '10.0.0.144/31'], // RFC 3021: a /31 holds two hosts
    ])
    expect(r.unplaced).toEqual([])
    expect(texts(r.free)).toEqual(['10.0.0.146/31', '10.0.0.148/30', '10.0.0.152/29', '10.0.0.160/27', '10.0.0.192/26'])
  })

  it('uses Azure sizing in azure mode', () => {
    const r = vlsm(
      parseCidr('10.1.0.0/24'),
      [
        { name: 'app', hosts: 3n },
        { name: 'web', hosts: 30n },
      ],
      'azure',
    )
    expect(r.allocations.map((a) => formatCidr(a.subnet))).toEqual(['10.1.0.0/26', '10.1.0.64/29'])
  })

  it('reports what does not fit', () => {
    const r = vlsm(parseCidr('10.0.0.0/26'), [
      { name: 'a', hosts: 40n },
      { name: 'b', hosts: 40n },
      { name: 'c', hosts: 500n },
    ])
    expect(r.allocations.map((a) => a.name)).toEqual(['a'])
    expect(r.unplaced.map((u) => [u.name, u.reason])).toEqual([
      ['c', 'needs a /23, bigger than the parent /26'],
      ['b', 'no room left for a /26'],
    ])
  })
})

describe('compareLists', () => {
  const list = (text: string) => text.split(/\s+/).filter(Boolean).map(parseCidr)
  const show = (l: Cidr[]) => l.map(formatCidr)

  it('splits addresses into only A, only B and both', () => {
    const c = compareLists(list('10.0.0.0/24 10.0.1.0/24 192.0.2.0/24'), list('10.0.1.0/24 10.0.2.0/24 192.0.2.0/25'))
    expect(show(c.onlyA)).toEqual(['10.0.0.0/24', '192.0.2.128/25'])
    expect(show(c.onlyB)).toEqual(['10.0.2.0/24'])
    expect(show(c.both)).toEqual(['10.0.1.0/24', '192.0.2.0/25'])
    expect(c.sameAddresses).toBe(false)
  })

  it('tells gone and narrowed entries apart', () => {
    const c = compareLists(list('10.0.0.0/24 10.0.1.0/24 192.0.2.0/24'), list('10.0.1.0/24 10.0.2.0/24 192.0.2.0/25'))
    expect(show(c.unchanged)).toEqual(['10.0.1.0/24'])
    expect(c.removed.map((e) => [formatCidr(e.cidr), e.coverage])).toEqual([
      ['10.0.0.0/24', 'none'],
      ['192.0.2.0/24', 'part'],
    ])
    expect(c.added.map((e) => [formatCidr(e.cidr), e.coverage])).toEqual([
      ['10.0.2.0/24', 'none'],
      ['192.0.2.0/25', 'all'],
    ])
  })

  it('sees a list written differently as the same addresses', () => {
    const c = compareLists(list('10.0.0.0/23 2001:db8::/48'), list('10.0.1.0/24 10.0.0.0/24 2001:db8::/48 2001:db8::/49'))
    expect(c.sameAddresses).toBe(true)
    expect(c.removed.map((e) => e.coverage)).toEqual(['all'])
    expect(c.added.map((e) => e.coverage)).toEqual(['all', 'all', 'all'])
  })

  it('counts addresses once where entries overlap, and keeps IPv4 and IPv6 apart', () => {
    expect(addressCount(list('10.0.0.0/24 10.0.0.0/25'))).toBe(256n)
    expect(show(intersect(list('10.0.0.0/8'), list('2001:db8::/32')))).toEqual([])
  })
})
