import { describe, expect, it } from 'vitest'
import { designHubSpoke, designUsage, plannerHref, specFromParams, specToParams, toHubSpokeCli, type HubSpokeSpec } from '@/core/azure/hub-spoke'
import { formatCidr } from '@/core/ip'

const spec: HubSpokeSpec = {
  supernet: '10.20.0.0/16',
  hubName: 'vnet-hub',
  hubPrefix: 22,
  hubSubnets: ['gateway', 'firewall', 'bastion'],
  spokes: [
    { name: 'vnet-prod', prefix: 20 },
    { name: 'vnet-test', prefix: 21 },
  ],
  onPrem: ['10.0.0.0/16'],
}

const cidrs = (s: HubSpokeSpec) => designHubSpoke(s).vnets.map((v) => (v.cidr ? formatCidr(v.cidr) : '-'))

describe('designHubSpoke', () => {
  it('places the hub first, then each spoke in the first block that fits', () => {
    const d = designHubSpoke(spec)
    expect(d.errors).toBe(0)
    expect(cidrs(spec)).toEqual(['10.20.0.0/22', '10.20.16.0/20', '10.20.8.0/21'])
    expect(d.vnets[0]!.plan!.subnets.map((s) => `${s.name} ${s.cidr}`)).toEqual([
      'GatewaySubnet 10.20.0.0/27',
      'AzureFirewallSubnet 10.20.0.64/26',
      'AzureBastionSubnet 10.20.0.128/26',
    ])
    expect(designUsage(d)).toEqual({ used: 1024n + 4096n + 2048n, size: 65536n })
    expect(d.free.map(formatCidr)).toEqual(['10.20.4.0/22', '10.20.32.0/19', '10.20.64.0/18', '10.20.128.0/17'])
  })

  it('carves around on-prem ranges inside the supernet', () => {
    const d = designHubSpoke({ ...spec, onPrem: ['10.20.0.0/22', '172.16.0.0/12'] })
    expect(d.onPrem.map((o) => o.insideSupernet)).toEqual([true, false])
    expect(d.issues).toEqual([{ severity: 'info', message: '10.20.0.0/22 overlaps the supernet; no VNet is placed on it' }])
    expect(cidrs({ ...spec, onPrem: ['10.20.0.0/22'] })[0]).toBe('10.20.4.0/22')
  })

  it('flags what does not fit, a hub too small and duplicate names', () => {
    const d = designHubSpoke({ ...spec, supernet: '10.20.0.0/20', hubPrefix: 26, spokes: [{ name: 'vnet-hub', prefix: 20 }] })
    expect(d.vnets[0]!.issues.map((i) => i.message)).toEqual([
      'The name vnet-hub is used twice',
      "AzureFirewallSubnet doesn't fit: the hub needs to be larger",
      "AzureBastionSubnet doesn't fit: the hub needs to be larger",
    ])
    expect(d.vnets[1]!.issues.map((i) => i.message)).toContain('No room left in the supernet for a /20')
  })

  it('reports bad input', () => {
    expect(designHubSpoke({ ...spec, supernet: '' }).issues[0]!.message).toMatch(/Add a supernet/)
    expect(designHubSpoke({ ...spec, supernet: '10.20.0.1/16' }).issues[0]!.message).toMatch(/host bits/)
    expect(designHubSpoke({ ...spec, supernet: '20.0.0.0/16' }).warnings).toBe(1)
    expect(designHubSpoke({ ...spec, onPrem: ['nope'] }).issues[0]!.message).toMatch(/^On-prem: "nope"/)
  })
})

describe('sharing and export', () => {
  it('round-trips through URL parameters', () => {
    const p = specToParams(spec)
    expect(p).toEqual({
      supernet: '10.20.0.0/16',
      hub: 'vnet-hub:22',
      hubsubnets: 'gateway,firewall,bastion',
      spokes: 'vnet-prod:20,vnet-test:21',
      onprem: '10.0.0.0/16',
    })
    expect(specFromParams(p)).toEqual(spec)
    expect(specFromParams({ ...p, hubsubnets: 'gateway,bogus,gateway' }).hubSubnets).toEqual(['gateway'])
  })

  it('links each VNet to the planner', () => {
    const hub = designHubSpoke(spec).vnets[0]!
    expect(plannerHref(hub.plan!)).toMatch(/^\/vnet-planner\?name=vnet-hub&spaces=10\.20\.0\.0%2F22&subnets=GatewaySubnet%3A/)
  })

  it('writes the VNets, hub subnets and peerings with gateway transit', () => {
    const cli = toHubSpokeCli(designHubSpoke(spec))
    expect(cli.match(/vnet create/g)).toHaveLength(3)
    expect(cli.match(/subnet create/g)).toHaveLength(3)
    expect(cli).toContain(
      '--name vnet-hub-to-vnet-prod --vnet-name vnet-hub --remote-vnet vnet-prod --allow-vnet-access --allow-forwarded-traffic --allow-gateway-transit',
    )
    expect(cli).toContain(
      '--name vnet-prod-to-vnet-hub --vnet-name vnet-prod --remote-vnet vnet-hub --allow-vnet-access --allow-forwarded-traffic --use-remote-gateways',
    )
    expect(toHubSpokeCli(designHubSpoke({ ...spec, hubSubnets: [] }))).not.toContain('gateway')
  })
})
