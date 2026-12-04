import { describe, expect, it } from 'vitest'
import { parseCidr, parseIp } from '@/core/ip'
import type { Route, RouteSource } from '@/core/model/route'
import { lookupRoute } from '@/core/analyze/route-lookup'

const route = (prefixText: string, source: RouteSource, extra: Partial<Route> = {}): Route => ({
  prefix: parseCidr(prefixText),
  prefixText,
  nextHopType: 'VirtualAppliance',
  nextHopIp: '10.100.1.4',
  source,
  state: 'Active',
  ...extra,
})

describe('lookupRoute', () => {
  it('prefers the longest prefix', () => {
    const r = lookupRoute([route('0.0.0.0/0', 'User'), route('10.0.0.0/8', 'Default'), route('10.1.0.0/16', 'Default')], parseIp('10.1.2.3'))
    expect(r.winner?.prefixText).toBe('10.1.0.0/16')
    expect(r.candidates.map((c) => c.lostBecause)).toEqual([undefined, 'less specific (/8 vs /16)', 'less specific (/0 vs /16)'])
  })

  it('breaks equal prefixes by source: User, then BGP, then Default', () => {
    const routes = [route('10.0.0.0/8', 'Default'), route('10.0.0.0/8', 'VirtualNetworkGateway'), route('10.0.0.0/8', 'User')]
    const r = lookupRoute(routes, parseIp('10.9.9.9'))
    expect(r.winner?.source).toBe('User')
    expect(r.candidates[1]?.lostBecause).toMatch(/user-defined beats BGP/)

    const bgpOnly = lookupRoute(routes.slice(0, 2), parseIp('10.9.9.9'))
    expect(bgpOnly.winner?.source).toBe('VirtualNetworkGateway')
  })

  it('never picks an Invalid route, even a more specific one', () => {
    const r = lookupRoute([route('0.0.0.0/0', 'User'), route('192.168.0.0/16', 'Default', { state: 'Invalid', nextHopType: 'None' })], parseIp('192.168.1.1'))
    expect(r.winner?.prefixText).toBe('0.0.0.0/0')
    expect(r.candidates[1]?.lostBecause).toMatch(/Invalid/)
  })

  it('explains a drop', () => {
    expect(lookupRoute([], parseIp('1.1.1.1')).explanation).toMatch(/No route/)
    const none = lookupRoute([route('10.66.0.0/16', 'User', { nextHopType: 'None', nextHopIp: undefined })], parseIp('10.66.1.1'))
    expect(none.explanation).toMatch(/dropped/)
  })

  it('keeps IPv4 and IPv6 apart', () => {
    expect(lookupRoute([route('0.0.0.0/0', 'User')], parseIp('2001:db8::1')).winner).toBeUndefined()
  })
})
