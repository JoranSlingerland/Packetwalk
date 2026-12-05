import { describe, expect, it } from 'vitest'
import {
  analyzePlan,
  findPlace,
  newSubnet,
  placeUnplaced,
  planFromParams,
  planToParams,
  repack,
  toAzureCli,
  toBicep,
  type VnetPlan,
} from '@/core/azure/vnet-plan'
import { formatCidr } from '@/core/ip'

const hub: VnetPlan = {
  name: 'vnet-hub',
  spaces: ['10.0.0.0/22'],
  subnets: [
    { name: 'GatewaySubnet', cidr: '10.0.0.0/27', purpose: 'gateway' },
    { name: 'AzureFirewallSubnet', cidr: '10.0.0.64/26', purpose: 'firewall' },
    { name: 'AzureBastionSubnet', cidr: '10.0.0.128/26', purpose: 'bastion' },
    { name: 'snet-dns-inbound', cidr: '10.0.1.0/28', purpose: 'dns-inbound' },
  ],
}

const messages = (plan: VnetPlan, i: number) => analyzePlan(plan).subnets[i]!.issues.map((x) => `${x.severity}: ${x.message}`)

describe('analyzePlan', () => {
  it('accepts a clean hub and works out usage and free space', () => {
    const a = analyzePlan(hub)
    expect(a.errors).toBe(0)
    expect(a.warnings).toBe(0)
    expect(a.subnets.map((s) => s.usable)).toEqual([27n, 59n, 59n, 11n])
    const space = a.spaces[0]!
    expect(space.used).toBe(32n + 64n + 64n + 16n)
    expect(space.free.map(formatCidr)).toEqual([
      '10.0.0.32/27',
      '10.0.0.192/26',
      '10.0.1.16/28',
      '10.0.1.32/27',
      '10.0.1.64/26',
      '10.0.1.128/25',
      '10.0.2.0/23',
    ])
    expect(space.subnets).toEqual([0, 1, 2, 3])
  })

  it('enforces the special subnet names and sizes from Microsoft docs', () => {
    const plan: VnetPlan = {
      ...hub,
      subnets: [
        { name: 'gateway', cidr: '10.0.0.0/28', purpose: 'gateway' },
        { name: 'AzureBastionSubnet', cidr: '10.0.0.64/27', purpose: 'bastion' },
        { name: 'snet-dns', cidr: '10.0.2.0/23', purpose: 'dns-outbound' },
        { name: 'snet-appgw', cidr: '10.0.0.128/26', purpose: 'app-gateway' },
      ],
    }
    expect(messages(plan, 0)).toEqual([
      'error: VPN or ExpressRoute gateway needs a subnet named exactly GatewaySubnet',
      expect.stringMatching(/^warning: Smaller than the recommended \/27: .*Basic VPN SKU/),
    ])
    expect(messages(plan, 1)).toEqual(['error: Too small: Azure Bastion needs /26 or larger'])
    expect(messages(plan, 2)).toContain('error: Too large: DNS Private Resolver outbound endpoint takes /24 at most')
    expect(messages(plan, 3)).toEqual([expect.stringMatching(/^warning: Smaller than the recommended \/24/)])
  })

  it('catches overlaps, strays, host bits, bad and duplicate names', () => {
    const plan: VnetPlan = {
      name: 'v',
      spaces: ['10.0.0.0/24', '10.0.0.128/25'],
      subnets: [
        { name: 'a', cidr: '10.0.0.0/25', purpose: 'workload' },
        { name: 'A', cidr: '10.0.0.64/26', purpose: 'workload' },
        { name: 'far', cidr: '10.9.0.0/24', purpose: 'workload' },
        { name: 'bits', cidr: '10.0.0.200/26', purpose: 'workload' },
        { name: '-bad', cidr: '10.0.0.248/29', purpose: 'workload' },
        { name: 'AzureBastionSubnet', cidr: '/26', purpose: 'workload' },
      ],
    }
    const a = analyzePlan(plan)
    expect(a.spaces[0]!.issues.map((i) => i.message)).toEqual(['Overlaps address space 10.0.0.128/25'])
    expect(messages(plan, 0)).toEqual(['error: The name a is used twice', 'error: Overlaps A (10.0.0.64/26)'])
    expect(messages(plan, 2)).toEqual(['error: Outside every address space'])
    expect(messages(plan, 3)).toEqual(['error: 10.0.0.200/26 has host bits set; did you mean 10.0.0.192/26?'])
    expect(messages(plan, 4)[0]).toMatch(/^error: Names use letters/)
    expect(messages(plan, 5)).toEqual([
      expect.stringMatching(/^warning: AzureBastionSubnet is reserved for Azure Bastion/),
      'error: Not placed yet: no free /26 in the address space',
    ])
  })

  it('checks the address spaces themselves', () => {
    const a = analyzePlan({ name: 'v', spaces: ['20.0.0.0/16', '169.254.0.0/24', '10.0.0.0/30', 'nonsense'], subnets: [] })
    expect(a.spaces.map((s) => s.issues.map((i) => i.severity))).toEqual([['warning'], ['error', 'warning'], ['error'], ['error']])
    expect(analyzePlan({ name: 'v', spaces: [], subnets: [] }).issues[0]!.message).toMatch(/Add an address space/)
  })
})

describe('placing subnets', () => {
  it('puts a new subnet in the smallest free block that fits', () => {
    expect(formatCidr(findPlace(hub, 27)!)).toBe('10.0.0.32/27')
    expect(formatCidr(findPlace(hub, 26)!)).toBe('10.0.0.192/26')
    expect(formatCidr(findPlace(hub, 24)!)).toBe('10.0.2.0/24')
    expect(findPlace(hub, 22)).toBeUndefined()
  })

  it('names and sizes new subnets by purpose', () => {
    expect(newSubnet(hub, 'route-server')).toEqual({ name: 'RouteServerSubnet', cidr: '10.0.0.192/26', purpose: 'route-server' })
    expect(newSubnet(hub, 'workload')).toEqual({ name: 'snet-app', cidr: '10.0.2.0/24', purpose: 'workload' })
    const withApp = { ...hub, subnets: [...hub.subnets, newSubnet(hub, 'workload')] }
    expect(newSubnet(withApp, 'workload').name).toBe('snet-app-2')
    expect(newSubnet({ ...hub, spaces: ['10.0.0.0/25'] }, 'app-gateway')).toMatchObject({ cidr: '/24' })
  })

  it('repacks largest first without gaps', () => {
    const plan: VnetPlan = {
      name: 'v',
      spaces: ['10.1.0.0/24'],
      subnets: [
        { name: 'small', cidr: '10.1.0.200/29', purpose: 'workload' },
        { name: 'big', cidr: '10.1.0.128/26', purpose: 'workload' },
        { name: 'mid', cidr: '/27', purpose: 'workload' },
      ],
    }
    expect(repack(plan).subnets.map((s) => `${s.name} ${s.cidr}`)).toEqual(['small 10.1.0.96/29', 'big 10.1.0.0/26', 'mid 10.1.0.64/27'])
  })
})

describe('sharing and exports', () => {
  it('round-trips through URL parameters', () => {
    const p = planToParams(hub)
    expect(p.subnets).toBe(
      'GatewaySubnet:10.0.0.0/27:gateway,AzureFirewallSubnet:10.0.0.64/26:firewall,AzureBastionSubnet:10.0.0.128/26:bastion,snet-dns-inbound:10.0.1.0/28:dns-inbound',
    )
    expect(planFromParams(p)).toEqual(hub)
    expect(planFromParams({ name: 'x', spaces: ' 10.0.0.0/16 ,', subnets: 'app:10.0.0.0/24' }).subnets).toEqual([
      { name: 'app', cidr: '10.0.0.0/24', purpose: 'workload' },
    ])
  })

  it('writes Bicep and Azure CLI with delegations for the DNS resolver', () => {
    const bicep = toBicep(hub)
    expect(bicep).toContain("name: 'vnet-hub'")
    expect(bicep).toContain("'10.0.0.0/22'")
    expect(bicep).toContain("name: 'GatewaySubnet'\n        properties: { addressPrefix: '10.0.0.0/27' }")
    expect(bicep).toContain("serviceName: 'Microsoft.Network/dnsResolvers'")
    const cli = toAzureCli(hub)
    expect(cli).toContain('az network vnet create --resource-group "$RG" --name vnet-hub --address-prefixes 10.0.0.0/22')
    expect(cli).toContain('--name snet-dns-inbound --address-prefixes 10.0.1.0/28 --delegations Microsoft.Network/dnsResolvers')
    expect(cli.match(/subnet create/g)).toHaveLength(4)
  })
})

describe('placeUnplaced', () => {
  it('places bare sizes once there is room, leaving placed subnets alone', () => {
    const plan: VnetPlan = {
      name: 'v',
      spaces: ['10.5.0.0/22'],
      subnets: [
        { name: 'nodes', cidr: '/23', purpose: 'workload' },
        { name: 'fixed', cidr: '10.5.0.0/24', purpose: 'workload' },
        { name: 'huge', cidr: '/16', purpose: 'workload' },
      ],
    }
    expect(placeUnplaced(plan).subnets.map((s) => s.cidr)).toEqual(['10.5.2.0/23', '10.5.0.0/24', '/16'])
  })
})
