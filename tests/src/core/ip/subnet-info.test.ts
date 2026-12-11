import { describe, expect, it } from 'vitest'
import { ipv4Sizes, parseCidr, subnetInfo, subnets64 } from '@/core/ip'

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

describe('ipv4Sizes', () => {
  const rows = new Map(ipv4Sizes().map((r) => [r.prefix, r]))

  it('lists every prefix with its mask, wildcard and counts', () => {
    expect(rows.size).toBe(25)
    expect(rows.get(24)).toEqual({ prefix: 24, mask: '255.255.255.0', wildcard: '0.0.0.255', addresses: 256n, usable: 254n, azureUsable: 251n })
    expect(rows.get(8)).toMatchObject({ mask: '255.0.0.0', addresses: 16_777_216n })
  })

  it("follows RFC 3021 for /31 and Azure's /29 smallest subnet", () => {
    expect(rows.get(29)).toMatchObject({ usable: 6n, azureUsable: 3n })
    expect(rows.get(30)!.usable).toBe(2n)
    expect(rows.get(30)!.azureUsable).toBeUndefined()
    expect(rows.get(31)!.usable).toBe(2n)
    expect(rows.get(31)!.azureUsable).toBeUndefined()
    expect(rows.get(32)!.usable).toBe(1n)
    expect(rows.get(32)!.azureUsable).toBeUndefined()
  })

  it('counts /64 subnets in an IPv6 prefix', () => {
    expect(subnets64(48)).toBe(65_536n)
    expect(subnets64(64)).toBe(1n)
    expect(subnets64(127)).toBe(0n)
  })
})
