import { describe, expect, it } from 'vitest'
import { parseCidr } from '@/core/ip'
import { azureSubnetInfo } from '@/core/azure/subnet'
import { AZURE_RULES_LAST_CHECKED } from '@/core/azure/subnet-rules'

describe('azure subnet rules', () => {
  it('were checked against Microsoft docs in the last six months', () => {
    // Failing? Recheck AZURE_RULES_SOURCES, fix what changed, move the date.
    const checked = new Date(`${AZURE_RULES_LAST_CHECKED}T00:00:00Z`)
    const sixMonthsAgo = new Date()
    sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 6)
    expect(checked.getTime()).toBeGreaterThan(sixMonthsAgo.getTime())
  })
})

describe('azureSubnetInfo', () => {
  it('lists the five reserved addresses', () => {
    const info = azureSubnetInfo(parseCidr('10.101.1.0/24'))
    expect(info.problems).toEqual([])
    expect(info.usable).toBe(251n)
    expect([info.firstUsable, info.lastUsable]).toEqual(['10.101.1.4', '10.101.1.254'])
    expect(info.reserved.map((r) => r.address)).toEqual(['10.101.1.0', '10.101.1.1', '10.101.1.2', '10.101.1.3', '10.101.1.255'])
  })

  it('/29 is the smallest', () => {
    expect(azureSubnetInfo(parseCidr('10.0.0.0/29')).usable).toBe(3n)
    expect(azureSubnetInfo(parseCidr('10.0.0.0/30')).problems[0]).toMatch(/minimum of \/29/)
  })

  it('/2 is the largest', () => {
    expect(azureSubnetInfo(parseCidr('0.0.0.0/1')).problems.some((p) => /maximum of \/2/.test(p))).toBe(true)
  })

  it('refuses ranges Azure does not allow in a VNet', () => {
    expect(azureSubnetInfo(parseCidr('169.254.0.0/24')).problems[0]).toMatch(/link local/)
    expect(azureSubnetInfo(parseCidr('168.63.129.0/24')).problems[0]).toMatch(/internal DNS/)
  })

  it('IPv6 subnets must be /64', () => {
    expect(azureSubnetInfo(parseCidr('2001:db8:102:1::/64')).problems).toEqual([])
    expect(azureSubnetInfo(parseCidr('2001:db8:102::/48')).problems[0]).toMatch(/exactly \/64/)
  })
})
