import { describe, expect, it } from 'vitest'
import { layoutPlan, PLAN_EXAMPLES, type PlanLayout } from '@/core/plan'
import { formatCidr, parseCidr, vlsm } from '@/core/ip'
import { analyzePlan } from '@/core/azure/vnet-plan'
import { designHubSpoke } from '@/core/azure/hub-spoke'

const example = (id: string) => PLAN_EXAMPLES.find((e) => e.id === id)!
const subnets = (l: PlanLayout, n = 0) => l.networks[n]!.subnets.map((s) => `${s.name} ${s.cidr ? formatCidr(s.cidr) : '-'}`)
const messages = (l: PlanLayout) => l.allIssues.map((i) => `${i.line === undefined ? '-' : i.line + 1} ${i.severity}: ${i.message}`)

describe('layoutPlan: parity with the tools it replaces', () => {
  it('Subnetting and VLSM: same allocation as vlsm() for its example, with both reservation modes', () => {
    const plan = example('subnets')
    for (const [rules, mode] of [
      ['generic', 'classic'],
      ['azure', 'azure'],
    ] as const) {
      const l = layoutPlan(plan.text, rules)
      const old = vlsm(
        parseCidr('10.20.0.0/24'),
        [
          { name: 'web', hosts: 100n },
          { name: 'app', hosts: 50n },
          { name: 'data', hosts: 20n },
          { name: 'mgmt', hosts: 10n },
        ],
        mode,
      )
      expect(subnets(l)).toEqual(old.allocations.map((a) => `${a.name} ${formatCidr(a.subnet)}`))
      expect(l.networks[0]!.subnets.map((s) => s.usable)).toEqual(old.allocations.map((a) => a.usable))
      expect(l.networks[0]!.free.map(formatCidr)).toEqual(old.free.map(formatCidr))
    }
  })

  it('VNet planner: the same checks as analyzePlan for its example', () => {
    const l = layoutPlan(example('vnet').text, 'azure')
    expect(l.errors).toBe(0)
    const old = analyzePlan({
      name: 'vnet-hub-weu',
      spaces: ['10.10.0.0/22'],
      subnets: [
        { name: 'GatewaySubnet', cidr: '10.10.0.0/27', purpose: 'gateway' },
        { name: 'AzureFirewallSubnet', cidr: '10.10.0.64/26', purpose: 'firewall' },
        { name: 'AzureBastionSubnet', cidr: '10.10.0.128/26', purpose: 'bastion' },
        { name: 'snet-dns-inbound', cidr: '10.10.1.0/28', purpose: 'dns-inbound' },
        { name: 'snet-dns-outbound', cidr: '10.10.1.16/28', purpose: 'dns-outbound' },
      ],
    })
    expect(l.networks[0]!.subnets.map((s) => s.purpose)).toEqual(old.subnets.map((s) => s.purpose))
    expect(l.networks[0]!.subnets.map((s) => s.issues)).toEqual(old.subnets.map((s) => s.issues))
    expect(l.networks[0]!.free.map(formatCidr)).toEqual(old.spaces[0]!.free.map(formatCidr))
  })

  it('Hub-and-spoke designer: the same VNets and hub subnets as designHubSpoke for its example', () => {
    const l = layoutPlan(example('hub-spoke').text, 'azure')
    expect(l.errors).toBe(0)
    const old = designHubSpoke({
      supernet: '10.20.0.0/16',
      hubName: 'vnet-hub-weu',
      hubPrefix: 22,
      hubSubnets: ['gateway', 'firewall', 'bastion', 'dns-inbound', 'dns-outbound'],
      spokes: [
        { name: 'vnet-spoke-prod', prefix: 20 },
        { name: 'vnet-spoke-test', prefix: 21 },
        { name: 'vnet-spoke-dev', prefix: 22 },
      ],
      onPrem: ['10.0.0.0/16', '192.168.0.0/16'],
    })
    expect(l.networks.map((n) => `${n.name} ${formatCidr(n.spaces[0]!)}`)).toEqual(old.vnets.map((v) => `${v.name} ${formatCidr(v.cidr!)}`))
    expect(subnets(l)).toEqual(old.vnets[0]!.plan!.subnets.map((s) => `${s.name} ${s.cidr}`))
    expect(l.free.map(formatCidr)).toEqual(old.free.map(formatCidr))
  })
})

describe('layoutPlan: placement', () => {
  it('never moves earlier lines when a line is added', () => {
    const before = layoutPlan('10.0.0.0/24\nsmall 10\nbig 100', 'generic')
    const after = layoutPlan('10.0.0.0/24\nsmall 10\nbig 100\nmore 20', 'generic')
    expect(subnets(after).slice(0, 2)).toEqual(subnets(before))
    expect(subnets(before)).toEqual(['small 10.0.0.0/28', 'big 10.0.0.128/25'])
  })

  it('keeps written addresses where they are and places the rest around them', () => {
    const l = layoutPlan('10.0.0.0/24\nauto /26\npinned 10.0.0.0/26', 'generic')
    expect(subnets(l)).toEqual(['auto 10.0.0.64/26', 'pinned 10.0.0.0/26'])
    expect(l.networks[0]!.subnets.map((s) => s.auto)).toEqual([true, false])
  })

  it('takes network sizes from the supernet in line order, around avoided ranges', () => {
    const l = layoutPlan('supernet 10.0.0.0/16\navoid 10.0.0.0/24\nvnet a /24\nvnet b 10.0.2.0/24\nvnet c /24', 'generic')
    expect(l.networks.map((n) => formatCidr(n.spaces[0]!))).toEqual(['10.0.1.0/24', '10.0.2.0/24', '10.0.3.0/24'])
    expect(messages(l)).toEqual(['2 info: 10.0.0.0/24 is inside the supernet; nothing is placed on it'])
  })

  it('splits a network into equal subnets', () => {
    const l = layoutPlan('10.0.0.0/24\nsplit into 4', 'generic')
    expect(l.networks[0]!.split).toMatchObject({ prefix: 26, total: 4n, usable: 62n })
    expect(l.networks[0]!.split!.subnets.map(formatCidr)).toEqual(['10.0.0.0/26', '10.0.0.64/26', '10.0.0.128/26', '10.0.0.192/26'])
    expect(l.networks[0]!.used).toBe(256n)
    const big = layoutPlan('10.0.0.0/8\nsplit into /24', 'generic').networks[0]!.split!
    expect(big.total).toBe(65536n)
    expect(big.subnets).toHaveLength(256)
  })

  it('handles IPv6 with generic rules', () => {
    const l = layoutPlan('2001:db8::/48\nlan /64\ndmz /64', 'generic')
    expect(subnets(l)).toEqual(['lan 2001:db8::/64', 'dmz 2001:db8:0:1::/64'])
    expect(l.errors).toBe(0)
  })

  it('names unnamed subnets and networks', () => {
    const l = layoutPlan('10.0.0.0/24\n100\n  10.0.0.128/26', 'generic')
    expect(l.networks[0]!.name).toBe('vnet-1')
    expect(subnets(l)).toEqual(['subnet-1 10.0.0.0/25', 'subnet-2 10.0.0.128/26'])
  })
})

describe('layoutPlan: checks', () => {
  it('reports what does not fit, overlaps and duplicates, by line', () => {
    const l = layoutPlan('10.0.0.0/24\nweb 200\napp 200\nx 10.0.0.0/28\ny 10.0.0.8/29\nz 10.9.0.0/28\nweb 2', 'generic')
    expect(messages(l)).toEqual([
      '2 error: No room left for a /24',
      '2 warning: The name web is used twice',
      '3 error: No room left for a /24',
      '5 error: Overlaps x (10.0.0.0/28)',
      "6 error: Outside vnet-1's address space",
      '7 warning: The name web is used twice',
    ])
  })

  it('applies Azure rules with Azure rules on, and not otherwise', () => {
    const text = 'vnet v 10.0.0.0/24\nGatewaySubnet /29\nbastion-ish /27 bastion'
    expect(layoutPlan(text, 'generic').errors).toBe(0)
    const azure = layoutPlan(text, 'azure')
    expect(messages(azure)).toEqual([
      expect.stringMatching(/^2 warning: Smaller than the recommended \/27/),
      '3 error: Azure Bastion needs a subnet named exactly AzureBastionSubnet',
      '3 error: Too small: Azure Bastion needs /26 or larger',
    ])
  })

  it('needs a supernet for sized networks, and one hub', () => {
    const l = layoutPlan('hub a /22\nhub b 10.0.0.0/24', 'azure')
    expect(messages(l)).toEqual([
      '1 error: A /22 is taken from the supernet: add a line like "supernet 10.20.0.0/16", or give this network its addresses',
      '2 error: There is already a hub: a',
    ])
  })

  it('flags networks that overlap each other or an avoided range', () => {
    const l = layoutPlan('avoid 10.0.0.0/16\nvnet a 10.0.0.0/24\nvnet b 10.0.0.0/25', 'generic')
    expect(messages(l)).toEqual([
      '2 error: 10.0.0.0/24 overlaps 10.0.0.0/16, which is kept free',
      '3 error: 10.0.0.0/25 overlaps 10.0.0.0/16, which is kept free',
      '3 error: 10.0.0.0/25 overlaps a (10.0.0.0/24)',
    ])
  })

  it('reports parse errors with the rest', () => {
    const l = layoutPlan('10.0.0.0/24\nweb\napp 10', 'generic')
    expect(l.errors).toBe(1)
    expect(subnets(l)).toEqual(['app 10.0.0.0/28'])
  })
})
