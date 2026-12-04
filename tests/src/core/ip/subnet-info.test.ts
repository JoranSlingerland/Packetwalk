import { describe, expect, it } from 'vitest'
import { parseCidr, subnetInfo } from '@/core/ip'

describe('subnetInfo', () => {
  it('IPv4 /24', () => {
    expect(subnetInfo(parseCidr('10.101.1.0/24'))).toEqual({
      cidr: '10.101.1.0/24',
      version: 4,
      network: '10.101.1.0',
      broadcast: '10.101.1.255',
      firstUsable: '10.101.1.1',
      lastUsable: '10.101.1.254',
      mask: '255.255.255.0',
      wildcard: '0.0.0.255',
      total: 256n,
      usable: 254n,
    })
  })

  it('IPv4 /31 and /32', () => {
    const p2p = subnetInfo(parseCidr('10.0.0.0/31'))
    expect([p2p.firstUsable, p2p.lastUsable, p2p.usable, p2p.broadcast]).toEqual(['10.0.0.0', '10.0.0.1', 2n, undefined])
    const host = subnetInfo(parseCidr('10.0.0.9/32'))
    expect([host.firstUsable, host.lastUsable, host.usable]).toEqual(['10.0.0.9', '10.0.0.9', 1n])
  })

  it('IPv6 /64', () => {
    const v6 = subnetInfo(parseCidr('2001:db8:102:1::/64'))
    expect(v6.broadcast).toBeUndefined()
    expect(v6.lastUsable).toBe('2001:db8:102:1:ffff:ffff:ffff:ffff')
    expect(v6.usable).toBe(2n ** 64n)
  })
})
