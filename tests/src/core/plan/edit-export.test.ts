import { describe, expect, it } from 'vitest'
import {
  addNetwork,
  addSubnet,
  freeNetworkName,
  removeNetwork,
  setSplit,
  editSubnet,
  freeName,
  parsePlan,
  hasUnpinned,
  insertAfter,
  layoutPlan,
  PLAN_EXAMPLES,
  pinAll,
  repack,
  replaceLine,
  toAzureCli,
  toBicep,
  toList,
} from '@/core/plan'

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

describe('GUI edits', () => {
  it('changes a subnet line in place, keeping its comment', () => {
    const text = 'vnet v 10.0.0.0/24\n  web 100 # front\n  dns /28 dns-inbound\n  10.0.0.240/28'
    const doc = parsePlan(text)
    expect(editSubnet(text, doc, 1, { name: 'frontend', size: '/25' })).toContain('  frontend /25 # front')
    expect(editSubnet(text, doc, 1, { purpose: 'app-gateway' })).toContain('  web 100 app-gateway # front')
    expect(editSubnet(text, doc, 2, { purpose: null })).toContain('  dns /28\n')
    expect(editSubnet(text, doc, 2, { purpose: 'workload' })).toContain('  dns /28\n')
    expect(editSubnet(text, doc, 3, { name: 'spare one' })).toContain('  spare-one 10.0.0.240/28')
    expect(editSubnet(text, doc, 0, { name: 'x' })).toBe(text)
  })

  it('adds a subnet pinned where the planner places it, at the end of its network', () => {
    const text = 'vnet a 10.0.0.0/24\n  web 10.0.0.0/25\n\nvnet b 10.1.0.0/24'
    const layout = layoutPlan(text, 'azure')
    const r = addSubnet(text, layout, 0, { name: 'GatewaySubnet', prefix: 27, purpose: 'gateway' }, (t) => layoutPlan(t, 'azure'))
    expect(r).toEqual({ text: 'vnet a 10.0.0.0/24\n  web 10.0.0.0/25\n  GatewaySubnet 10.0.0.128/27 gateway\n\nvnet b 10.1.0.0/24', line: 2 })
    const empty = addSubnet(text, layout, 1, { name: 'app', prefix: 26 }, (t) => layoutPlan(t, 'azure'))
    expect(empty.text.endsWith('vnet b 10.1.0.0/24\n  app 10.1.0.0/26')).toBe(true)
    expect(freeName(layout, 0, 'web')).toBe('web-2')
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

describe('network edits', () => {
  it('adds a spoke pinned where it lands in the supernet', () => {
    const text = 'supernet 10.20.0.0/16\nhub vnet-hub 10.20.0.0/22\n'
    const layout = layoutPlan(text, 'azure')
    const r = addNetwork(text, layout, { role: 'spoke', name: freeNetworkName(layout, 'vnet-spoke'), prefix: 22 })
    expect(r).toEqual({ text: 'supernet 10.20.0.0/16\nhub vnet-hub 10.20.0.0/22\n\nspoke vnet-spoke-1 10.20.4.0/22\n', line: 3 })
  })

  it('adds a network in 10.0.0.0/8 when there is no supernet, around the others', () => {
    const text = '10.0.0.0/24\nweb 10'
    const r = addNetwork(text, layoutPlan(text, 'generic'), { role: 'network', name: 'x', prefix: 24 })
    expect(r.text).toBe('10.0.0.0/24\nweb 10\n\n10.0.1.0/24\n')
    expect(addNetwork('', layoutPlan('', 'generic'), { role: 'vnet', name: 'v', prefix: 16 }).text).toBe('vnet v 10.0.0.0/16\n')
  })

  it('names networks without clashing', () => {
    const layout = layoutPlan('hub vnet-hub 10.0.0.0/24\nspoke vnet-spoke-1 10.0.1.0/24', 'azure')
    expect(freeNetworkName(layout, 'vnet-spoke')).toBe('vnet-spoke-2')
    expect(freeNetworkName(layout, 'vnet-hub', false)).toBe('vnet-hub-1')
    expect(freeNetworkName(layout, 'vnet-hub-weu', false)).toBe('vnet-hub-weu')
  })

  it('removes a network with its subnets, and the blank line it leaves', () => {
    const text = 'vnet a 10.0.0.0/24\n  web 10\n\nvnet b 10.1.0.0/24\n  app 10\n  # note\n  db 10\n\nvnet c 10.2.0.0/24'
    expect(removeNetwork(text, parsePlan(text), 1)).toBe('vnet a 10.0.0.0/24\n  web 10\n\nvnet c 10.2.0.0/24')
    expect(removeNetwork(text, parsePlan(text), 2)).toBe('vnet a 10.0.0.0/24\n  web 10\n\nvnet b 10.1.0.0/24\n  app 10\n  # note\n  db 10\n')
  })
})

describe('split edits', () => {
  it('adds a split line under the network', () => {
    const text = '10.0.0.0/24\n'
    const out = setSplit(text, parsePlan(text), 0, { kind: 'count', count: 4 })
    expect(out).toBe('10.0.0.0/24\n  split into 4\n')
    expect(layoutPlan(out, 'generic').networks[0]!.split!.prefix).toBe(26)
  })

  it('rewrites an existing split in place, keeping its indent and comment', () => {
    const text = 'vnet lab 10.0.0.0/24\n    split into 4  # quarters\n\nvnet other 10.1.0.0/24\n'
    const out = setSplit(text, parsePlan(text), 0, { kind: 'prefix', prefix: 27 })
    expect(out).toBe('vnet lab 10.0.0.0/24\n    split into /27  # quarters\n\nvnet other 10.1.0.0/24\n')
  })

  it('removes the split', () => {
    const text = '10.0.0.0/24\n  split into /26\n'
    expect(setSplit(text, parsePlan(text), 0, null)).toBe('10.0.0.0/24\n')
  })

  it('leaves text alone for a missing network or nothing to remove', () => {
    const text = '10.0.0.0/24\n'
    expect(setSplit(text, parsePlan(text), 3, { kind: 'count', count: 2 })).toBe(text)
    expect(setSplit(text, parsePlan(text), 0, null)).toBe(text)
  })
})
