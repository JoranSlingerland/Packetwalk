import { describe, expect, it } from 'vitest'
import { formatCidr, parseCidr, parseIp } from '@/core/ip'
import { computeMtu, ENCAPSULATIONS } from '@/core/net/mtu'
import { detectRouteFormat, parseRoutes } from '@/core/parsers/detect'
import { parseSimpleRoutes } from '@/core/parsers/simple-routes'
import { containing, findOverlaps, overlapping } from '@/core/analyze/overlaps'
import { lookupRoute } from '@/core/analyze/route-lookup'

const items = (...pairs: [string, string][]) => pairs.map(([label, c]) => ({ label, cidr: parseCidr(c) }))

describe('findOverlaps', () => {
  it('finds nested and duplicate prefixes', () => {
    const pairs = findOverlaps(
      items(
        ['hub', '10.100.0.0/16'],
        ['spoke1', '10.101.0.0/16'],
        ['fw', '10.100.1.0/26'],
        ['all', '10.0.0.0/8'],
        ['hub-again', '10.100.0.0/16'],
        ['v6', '2001:db8::/32'],
      ),
    )
    expect(pairs.map((p) => `${p.outer.label} ${p.relation} ${p.inner.label}`)).toEqual([
      'all contains hub',
      'all contains hub-again',
      'hub duplicate hub-again',
      'all contains fw',
      'hub contains fw',
      'hub-again contains fw',
      'all contains spoke1',
    ])
  })

  it('finds nothing in disjoint lists', () => {
    expect(findOverlaps(items(['a', '10.0.0.0/24'], ['b', '10.0.1.0/24']))).toEqual([])
  })

  it('answers containment and overlap questions', () => {
    const list = items(['hub', '10.100.0.0/16'], ['fw', '10.100.1.0/26'], ['spoke', '10.101.0.0/16'])
    expect(containing(list, parseIp('10.100.1.4')).map((i) => i.label)).toEqual(['fw', 'hub'])
    expect(overlapping(list, parseCidr('10.100.0.0/20')).map((m) => `${m.item.label} ${m.relation}`)).toEqual(['hub contains', 'fw inside'])
  })
})

describe('computeMtu', () => {
  it('plain Ethernet gives the classic 1460 MSS', () => {
    expect(computeMtu(1500, [], 4)).toEqual({ innerMtu: 1500, overhead: 0, mss: 1460, mssWithTimestamps: 1448 })
    expect(computeMtu(1500, [], 6).mss).toBe(1440)
  })

  it('adds up stacked overheads', () => {
    const byId = (id: string) => ENCAPSULATIONS.find((e) => e.id === id)!
    const r = computeMtu(1500, [byId('esp-gcm'), byId('nat-t')], 4)
    expect(r.overhead).toBe(65)
    expect(r.innerMtu).toBe(1435)
    expect(computeMtu(1500, [{ bytes: 4, count: 2 }], 4).overhead).toBe(8)
  })
})

describe('simple route lists', () => {
  it('reads prefix + next hop, Azure types and ip route output', () => {
    const { items: routes, warnings } = parseSimpleRoutes(`
      # comment
      10.0.0.0/8 10.100.1.4
      10.66.0.0/16 None
      10.1.0.0/16 VirtualAppliance 10.100.1.4
      default via 192.168.1.1 dev eth0 proto dhcp metric 100
      192.168.1.0/24 dev eth0 proto kernel scope link src 192.168.1.20
      blackhole 172.16.0.0/12
      not-a-prefix 1.2.3.4
    `)
    expect(routes.map((r) => [r.prefixText, r.nextHopType, r.nextHopIp ?? '', r.name ?? ''])).toEqual([
      ['10.0.0.0/8', 'Gateway', '10.100.1.4', ''],
      ['10.66.0.0/16', 'None', '', ''],
      ['10.1.0.0/16', 'VirtualAppliance', '10.100.1.4', ''],
      ['0.0.0.0/0', 'Gateway', '192.168.1.1', ''],
      ['192.168.1.0/24', 'Gateway', '', 'connected (dev eth0)'],
      ['172.16.0.0/12', 'None', '', ''],
    ])
    expect(warnings).toHaveLength(1)
    expect(lookupRoute(routes, parseIp('10.1.2.3')).winner?.prefixText).toBe('10.1.0.0/16')
  })
})

describe('route format detection', () => {
  it('tells the formats apart', () => {
    expect(detectRouteFormat('﻿Source,State,Address Prefixes,Next Hop Type,Next Hop IP Address\n')).toBe('azure-effective-routes')
    expect(detectRouteFormat('{"data":[{"routeTable":"rt","nextHopType":"None"}]}')).toBe('arg-route-tables')
    expect(detectRouteFormat('10.0.0.0/8 10.1.1.1')).toBe('simple')
    expect(detectRouteFormat('[1, 2')).toBe('simple')
  })

  it('parses route tables into one set per table', () => {
    const r = parseRoutes(
      '[{"routeTable":"rt-a","nextHopType":"None","prefix":"10.66.0.0/16"},{"routeTable":"rt-b","nextHopType":"Internet","prefix":"0.0.0.0/0"}]',
    )
    expect(r.sets.map((s) => [s.name, s.routes.map((x) => formatCidr(x.prefix))])).toEqual([
      ['rt-a', ['10.66.0.0/16']],
      ['rt-b', ['0.0.0.0/0']],
    ])
  })
})
