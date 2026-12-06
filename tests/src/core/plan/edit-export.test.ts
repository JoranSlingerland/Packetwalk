import { describe, expect, it } from 'vitest'
import { hasUnpinned, insertAfter, layoutPlan, PLAN_EXAMPLES, pinAll, repack, replaceLine, toAzureCli, toBicep, toList } from '@/core/plan'

const hubSpoke = PLAN_EXAMPLES.find((e) => e.id === 'hub-spoke')!.text

describe('plan edits', () => {
  it('pins every placed line to its address, keeping comments and spacing', () => {
    const text = '10.0.0.0/24  # lab\n  web 100   # front\n  app /26\n'
    const pinned = pinAll(text, layoutPlan(text, 'generic'))
    expect(pinned).toBe('10.0.0.0/24  # lab\n  web 10.0.0.0/25   # front\n  app 10.0.0.128/26\n')
    expect(hasUnpinned(layoutPlan(pinned, 'generic'))).toBe(false)
    expect(layoutPlan(pinned, 'generic').networks[0]!.subnets.map((s) => s.auto)).toEqual([false, false])
  })

  it('pins sized networks too', () => {
    const pinned = pinAll(hubSpoke, layoutPlan(hubSpoke, 'azure'))
    expect(pinned).toContain('hub vnet-hub-weu 10.20.0.0/22')
    expect(pinned).toContain('spoke vnet-spoke-prod 10.20.16.0/20')
    expect(pinned).toContain('  GatewaySubnet 10.20.0.0/27')
  })

  it('repacks largest first and writes the addresses', () => {
    const text = '10.0.0.0/24\nsmall 10\nbig 100\nmid 10.0.0.64/26'
    expect(repack(text, layoutPlan(text, 'generic'))).toBe('10.0.0.0/24\nsmall 10.0.0.192/28\nbig 10.0.0.0/25\nmid 10.0.0.128/26')
  })

  it('replaces, removes and inserts lines, keeping the line ending', () => {
    expect(replaceLine('a\r\nb\r\nc', 1, ['x', 'y'])).toBe('a\r\nx\r\ny\r\nc')
    expect(replaceLine('a\nb\nc', 1, [])).toBe('a\nc')
    expect(insertAfter('a\nb', 0, ['n'])).toBe('a\nn\nb')
    expect(insertAfter('a', -1, ['top'])).toBe('top\na')
  })
})

describe('plan exports', () => {
  const layout = layoutPlan(hubSpoke, 'azure')

  it('lists every subnet with its prefix and usable hosts', () => {
    const list = toList(layoutPlan('10.0.0.0/24\nweb 100\n\n10.1.0.0/24\nsplit into 2', 'generic'))
    expect(list).toBe('# vnet-1\t10.0.0.0/24\nweb\t10.0.0.0/25\t126\n\n# vnet-2\t10.1.0.0/24\nvnet-2-1\t10.1.0.0/25\t126\nvnet-2-2\t10.1.0.128/25\t126\n')
  })

  it('writes Azure CLI for every VNet, with peerings and gateway transit', () => {
    const cli = toAzureCli(layout)
    expect(cli).toContain('az network vnet create --resource-group "$RG" --name vnet-spoke-dev --address-prefixes 10.20.4.0/22')
    expect(cli).toContain('--name snet-dns-inbound --address-prefixes 10.20.0.32/28 --delegations Microsoft.Network/dnsResolvers')
    expect(cli).toContain(
      '--name vnet-hub-weu-to-vnet-spoke-prod --vnet-name vnet-hub-weu --remote-vnet vnet-spoke-prod --allow-vnet-access --allow-forwarded-traffic --allow-gateway-transit',
    )
    expect(cli.match(/peering create/g)).toHaveLength(6)
  })

  it('writes Bicep with a resource per VNet and peerings to the hub', () => {
    const bicep = toBicep(layout)
    expect(bicep.match(/'Microsoft.Network\/virtualNetworks@/g)).toHaveLength(4)
    expect(bicep).toContain("resource vnetHubWeu 'Microsoft.Network/virtualNetworks@2024-05-01'")
    expect(bicep).toContain("resource vnetHubWeuToVnetSpokeProd 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-05-01'")
    expect(bicep).toContain('remoteVirtualNetwork: { id: vnetSpokeProd.id }')
    expect(bicep).toContain('allowGatewayTransit: true')
    expect(bicep.match(/virtualNetworkPeerings@/g)).toHaveLength(6)
  })
})
