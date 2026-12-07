import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildEstate, runChecks, type CheckResult } from '@/core/checks'
import { importFile, type ImportedFile, type Row } from '@/core/imports'
import { QUERIES } from '@/tools/queries/library'

const exportsDir = join(import.meta.dirname, '../../../corpus/estate/exports')

function load(id: string): ImportedFile {
  const r = importFile(`${id}.json`, readFileSync(join(exportsDir, `${id}.json`), 'utf8'), QUERIES)
  if ('error' in r) throw new Error(r.error)
  return r.file
}

const ALL = QUERIES.map((q) => q.id)

/** The sample estate's imports, optionally with some rows changed. */
function estate(ids = ALL, tweak: Partial<Record<string, (rows: Row[]) => Row[]>> = {}) {
  const files = ids.map((id) => {
    const f = load(id)
    return tweak[id] ? { ...f, rows: tweak[id](structuredClone(f.rows)) } : f
  })
  return buildEstate(files)
}

const byId = (results: CheckResult[], id: string) => results.find((r) => r.check.id === id)!
const messages = (results: CheckResult[], id: string) => byId(results, id).findings.map((f) => `${f.severity}: ${f.message}`)

describe('estate checks on the sample estate', () => {
  const results = runChecks(estate())

  it('reads the estate without problems', () => {
    expect(estate().problems).toEqual([])
  })

  it("reads each vWAN hub's WAN and firewall, and which VPN sites its gateway connects", () => {
    const e = estate()
    expect(e.hubs.map((h) => [h.name, h.wan, h.wanType, h.firewallId.split('/').pop()])).toEqual([['vhub-neu', 'vwan-corp', 'Standard', 'afw-vhub-neu']])
    expect(e.vwanSiteLinks.map((l) => [l.hubId.split('/').pop(), l.siteId.split('/').pop(), l.status])).toEqual([['vhub-neu', 'site-branch1', 'Connected']])
  })

  it('runs every check', () => {
    expect(results.every((r) => r.missing.length === 0 && r.notCovered.length === 0)).toBe(true)
  })

  it('finds exactly the overlaps built into it', () => {
    expect(messages(results, 'overlaps')).toEqual([
      'error: VNet vnet-spoke2 and Local network gateway lgw-dc2 overlap: 10.102.0.0/16 and 10.102.0.0/16. Routes to one of them shadow the other: some addresses become unreachable.',
      'warning: VNet vnet-spoke1 and VNet vnet-legacy overlap: 10.101.0.0/16 and 10.101.128.0/20. They can never be peered or routed to each other.',
    ])
  })

  it('finds the out-of-sync peering', () => {
    expect(messages(results, 'peering-sync')).toEqual([
      'warning: spoke2-to-hub on vnet-spoke2 is LocalNotInSync: sync it so both sides see the current address space.',
    ])
  })

  it('finds the routing problems built into it', () => {
    expect(messages(results, 'route-next-hop')).toEqual([
      'error: rt-hub-shared / old-nva (10.99.0.0/16) goes to 10.100.5.20, in vnet-hub, but no NIC, load balancer or firewall holds it.',
    ])
    expect(messages(results, 'route-symmetry')).toEqual([
      'warning: rt-spoke2 sends 10.101.0.0/16 from snet-web, snet-aks in vnet-spoke2 through 10.100.1.4, but snet-pe in vnet-spoke1 answers 10.102.1.0/24, 10.102.16.0/20 to the gateway (learned over BGP), skipping the appliance.',
      'warning: rt-hub-gateway sends 10.101.0.0/16 from GatewaySubnet in vnet-hub through 10.100.1.4, but snet-pe in vnet-spoke1 answers 192.168.10.0/24, 192.168.20.0/24, 172.16.0.0/16 to the gateway (learned over BGP), skipping the appliance.',
      'warning: rt-hub-gateway sends 10.102.0.0/16 from GatewaySubnet in vnet-hub through 10.100.1.4, but snet-web, snet-aks in vnet-spoke2 answer 192.168.20.0/24, 172.16.0.0/16 to the gateway (learned over BGP), skipping the appliance.',
    ])
    expect(messages(results, 'route-siblings')).toEqual(['warning: snet-pe in vnet-spoke1 has no route table, while snet-app, snet-data have one.'])
    expect(messages(results, 'route-table-unused')).toEqual(['info: rt-unused is attached to no subnet.'])
  })

  it('finds the NSG problems built into it', () => {
    expect(messages(results, 'nsg-open-inbound')).toEqual(['error: nsg-spoke2-web: allow-ssh-temp (300) allows SSH (22) from *.'])
    expect(messages(results, 'nsg-shadowed')).toEqual([
      'warning: nsg-spoke1-app: deny-https-from-jump (105, Deny) never applies; allow-https-from-hub (100) allows all of it first.',
    ])
    expect(messages(results, 'nsg-missing')).toEqual([
      'warning: snet-dns-inbound in vnet-hub has no NSG.',
      'warning: snet-nva in vnet-hub has no NSG.',
      'warning: snet-pe in vnet-spoke1 has no NSG.',
      'warning: snet-aks in vnet-spoke2 has no NSG.',
      'warning: snet-app in vnet-spoke3 has no NSG.',
    ])
    expect(messages(results, 'nsg-unused')).toEqual(['info: nsg-spoke2-old is attached to no subnet or NIC.'])
  })

  it('finds the private endpoint and DNS problems built into it', () => {
    expect(messages(results, 'dns-record-stale')).toEqual([
      'error: old-app.privatelink.vaultcore.azure.net points at 10.101.3.9, which no NIC, firewall or load balancer holds.',
    ])
    expect(messages(results, 'pe-dns-record')).toEqual([
      'warning: pe-sql-spoke1: sql-spoke1-app.database.windows.net (10.101.3.5) has no A record in any privatelink zone.',
    ])
    expect(messages(results, 'pe-connection')).toEqual([
      'warning: pe-sql-spoke1 to sql-spoke1-app (sqlServer) is Pending, a manual connection: no traffic flows until it is approved.',
    ])
    expect(messages(results, 'dns-zone-reach')).toEqual([
      "warning: vnet-spoke2 uses Azure-provided DNS, but isn't linked to privatelink.vaultcore.azure.net: those names resolve to public addresses there.",
      "warning: vnet-spoke3 uses Azure-provided DNS, but isn't linked to privatelink.vaultcore.azure.net: those names resolve to public addresses there.",
    ])
    expect(messages(results, 'dns-zone-unlinked')).toEqual(['info: privatelink.blob.core.windows.net is linked to no VNet and holds no records.'])
  })

  it('finds nothing else', () => {
    const found = ['overlaps', 'peering-sync', 'route-next-hop', 'route-symmetry', 'route-siblings', 'route-table-unused']
    const dns = ['dns-record-stale', 'pe-dns-record', 'pe-connection', 'dns-zone-reach', 'dns-zone-unlinked']
    const others = results.filter((r) => ![...found, 'nsg-open-inbound', 'nsg-shadowed', 'nsg-missing', 'nsg-unused', ...dns].includes(r.check.id))
    expect(others.flatMap((r) => r.findings)).toEqual([])
  })
})

describe('skipping', () => {
  it('skips a check without the imports it needs, and says what an optional import would add', () => {
    const results = runChecks(estate(['vnets']))
    expect(byId(results, 'peering-sync')).toMatchObject({ missing: ['peerings'], findings: [] })
    expect(byId(results, 'overlaps')).toMatchObject({ missing: [], notCovered: ['peerings', 'hybrid', 'vwan-sites', 'vwan-hubs'] })
    // Without the gateways and sites, only the VNet overlap is left.
    expect(messages(results, 'overlaps')).toHaveLength(1)
  })
})

describe('addressing', () => {
  it('calls a VNet overlap an error when the two are peered', () => {
    // spoke2 is peered with the hub; give it a range inside the hub's.
    const results = runChecks(
      estate(ALL, {
        vnets: (rows) => rows.map((r) => (r.vnet === 'vnet-spoke2' ? { ...r, addressSpace: [...(r.addressSpace as string[]), '10.100.200.0/24'] } : r)),
      }),
    )
    expect(messages(results, 'overlaps')).toContainEqual(
      'error: VNet vnet-hub and VNet vnet-spoke2 overlap: 10.100.0.0/16 and 10.100.200.0/24. They are peered, which Azure does not allow with overlapping space.',
    )
  })

  it('flags subnets nearly full and full', () => {
    const nic = (n: number, subnetId: string, ip: string): Row => ({ nic: `nic-${n}`, nicId: `/x/nic-${n}`, privateIp: ip, subnetId, ipForwarding: false })
    const pe =
      '/subscriptions/00000000-0000-0000-0000-000000000002/resourcegroups/rg-spoke1-network/providers/microsoft.network/virtualnetworks/vnet-spoke1/subnets/snet-pe'
    // snet-pe is a /27: 27 usable. Two NICs are there already.
    const results = runChecks(estate(ALL, { nics: (rows) => [...rows, ...Array.from({ length: 21 }, (_, i) => nic(i, pe, `10.101.3.${10 + i}`))] }))
    expect(messages(results, 'subnet-usage')).toEqual(['warning: snet-pe in vnet-spoke1 (10.101.3.0/27): 23 of 27 usable addresses taken by NICs.'])
    const full = runChecks(estate(ALL, { nics: (rows) => [...rows, ...Array.from({ length: 25 }, (_, i) => nic(i, pe, `10.101.3.${6 + i}`))] }))
    expect(messages(full, 'subnet-usage')[0]).toMatch(/^error: .* 27 of 27 .*no room for another/)
  })

  it('flags a DNS server that nothing holds, and accepts a resolver subnet', () => {
    const results = runChecks(
      estate(ALL, {
        vnets: (rows) => rows.map((r) => (r.vnet === 'vnet-spoke1' ? { ...r, dnsServers: ['10.100.3.4', '10.100.4.9', '10.100.200.1', '192.168.10.10'] } : r)),
      }),
    )
    expect(messages(results, 'dns-servers')).toEqual([
      'error: vnet-spoke1 uses DNS server 10.100.4.9, in snet-shared of vnet-hub, but no NIC, firewall or DNS resolver holds it.',
      "error: vnet-spoke1 uses DNS server 10.100.200.1, inside a VNet's address space but in no subnet.",
    ])
  })
})

describe('peering', () => {
  const peering = (name: string, change: Row) => (rows: Row[]) => rows.map((r) => (r.peering === name ? { ...r, ...change } : r))

  it('flags a peering that is not connected', () => {
    const results = runChecks(estate(ALL, { peerings: peering('hub-to-spoke1', { state: 'Disconnected' }) }))
    expect(messages(results, 'peering-connected')).toEqual(['error: hub-to-spoke1 on vnet-hub is Disconnected: no traffic flows over it.'])
  })

  it('flags a one-sided peering, but not one to a VNet outside the imports', () => {
    const results = runChecks(estate(ALL, { peerings: (rows) => rows.filter((r) => r.peering !== 'spoke1-to-hub') }))
    expect(messages(results, 'peering-connected')).toEqual(["error: hub-to-spoke1 on vnet-hub has no peering back from the other VNet, so traffic can't flow."])
  })

  it('flags remote gateways that are not offered or do not exist', () => {
    const noTransit = runChecks(estate(ALL, { peerings: peering('hub-to-spoke1', { allowGatewayTransit: false }) }))
    expect(messages(noTransit, 'peering-gateways')).toEqual([
      "error: vnet-spoke1 uses remote gateways over spoke1-to-hub, but vnet-hub doesn't allow gateway transit on hub-to-spoke1.",
    ])
    const noGateway = runChecks(estate(ALL, { hybrid: (rows) => rows.filter((r) => r.kind !== 'virtualnetworkgateways') }))
    expect(messages(noGateway, 'peering-gateways')).toEqual([
      'error: vnet-spoke1 uses remote gateways over spoke1-to-hub, but vnet-hub has no VPN or ExpressRoute gateway.',
      'error: vnet-spoke2 uses remote gateways over spoke2-to-hub, but vnet-hub has no VPN or ExpressRoute gateway.',
    ])
  })

  it('flags remote gateways used twice', () => {
    const results = runChecks(
      estate(ALL, { peerings: (rows) => [...rows, { ...rows.find((r) => r.peering === 'spoke1-to-hub')!, peering: 'spoke1-to-other' }] }),
    )
    expect(messages(results, 'peering-gateways')).toContainEqual(
      'error: vnet-spoke1 uses remote gateways on 2 peerings (spoke1-to-hub, spoke1-to-other); only one is allowed.',
    )
  })

  it('flags forwarded traffic refused from a VNet with an NVA or firewall', () => {
    const results = runChecks(estate(ALL, { peerings: peering('spoke1-to-hub', { allowForwardedTraffic: false }) }))
    expect(messages(results, 'peering-forwarding')).toEqual([
      "warning: spoke1-to-hub on vnet-spoke1 doesn't allow forwarded traffic, but vnet-hub forwards through nic-hub-nva01 (10.100.5.4), nic-hub-nva01 (2001:db8:100:1::4), nic-hub-nva02 (10.100.5.5), afw-hub (10.100.1.4).",
    ])
  })
})

describe('routing', () => {
  const routeTable = (name: string, change: (r: Row) => Row) => (rows: Row[]) => rows.map((r) => (r.routeTable === name ? change(r) : r))

  it('flags a load balancer next hop that forwards badly', () => {
    const offNic = runChecks(estate(ALL, { nics: (rows) => rows.map((r) => (r.nic === 'nic-hub-nva02' ? { ...r, ipForwarding: false } : r)) }))
    expect(messages(offNic, 'route-next-hop')).toContainEqual(
      'error: rt-hub-shared / dc2-via-nva (172.16.0.0/16) goes to 10.100.5.10 on lb-hub-nva, but its backend nic-hub-nva02 has IP forwarding off, so forwarded traffic is dropped.',
    )
    const ha = (rules: unknown) =>
      (rules as { properties: Record<string, unknown> }[]).map((x) => ({
        ...x,
        properties: { ...x.properties, protocol: 'Tcp', frontendPort: 443, backendPort: 443 },
      }))
    const noHa = runChecks(estate(ALL, { 'load-balancers': (rows) => rows.map((r) => ({ ...r, rules: ha(r.rules) })) }))
    expect(messages(noHa, 'route-next-hop')).toContainEqual(
      'warning: rt-hub-shared / dc2-via-nva (172.16.0.0/16) goes to 10.100.5.10, frontend of lb-hub-nva, which has no HA ports rule: only the ports of its rules are forwarded, the rest is dropped.',
    )
    const noRule = runChecks(estate(ALL, { 'load-balancers': (rows) => rows.map((r) => ({ ...r, rules: [] })) }))
    expect(messages(noRule, 'route-next-hop')).toContainEqual(
      'error: rt-hub-shared / dc2-via-nva (172.16.0.0/16) goes to 10.100.5.10, frontend of lb-hub-nva, which has no load-balancing rule: nothing is forwarded.',
    )
  })

  it('flags a NIC next hop with IP forwarding off', () => {
    const results = runChecks(estate(ALL, { nics: (rows) => rows.map((r) => (r.nic === 'nic-hub-nva01' ? { ...r, ipForwarding: false } : r)) }))
    expect(messages(results, 'route-next-hop')).toContainEqual(
      'error: rt-spoke2 / default-v6-to-fw (::/0) goes to 2001:db8:100:1::4 on nic-hub-nva01, which has IP forwarding off, so forwarded traffic is dropped.',
    )
  })

  it('flags propagation off and a default route on the GatewaySubnet', () => {
    const results = runChecks(
      estate(ALL, {
        'route-tables': (rows) => [
          ...routeTable('rt-hub-gateway', (r) => ({ ...r, disableBgp: true }))(rows),
          { ...rows.find((r) => r.routeTable === 'rt-hub-gateway')!, disableBgp: true, routeName: 'default-to-fw', prefix: '0.0.0.0/0' },
        ],
      }),
    )
    expect(messages(results, 'route-gateway-subnet')).toEqual([
      'error: rt-hub-gateway on the GatewaySubnet of vnet-hub turns gateway route propagation off.',
      'error: rt-hub-gateway on the GatewaySubnet of vnet-hub has a default route (default-to-fw), which Azure does not support there.',
    ])
  })

  it('notes a spoke route table without a default route', () => {
    const results = runChecks(estate(ALL, { 'route-tables': (rows) => rows.filter((r) => !(r.routeTable === 'rt-spoke2' && r.routeName === 'default-to-fw')) }))
    expect(messages(results, 'route-default')).toEqual([
      'info: rt-spoke2 (in vnet-spoke2) has no 0.0.0.0/0 route: internet traffic leaves without the firewall.',
    ])
  })

  it('says replies are dropped when the way back is a None route', () => {
    const results = runChecks(estate(ALL, { peerings: (rows) => rows.map((r) => (r.peering === 'spoke1-to-hub' ? { ...r, useRemoteGateways: false } : r)) }))
    expect(messages(results, 'route-symmetry')).toContainEqual(
      "error: rt-hub-gateway sends 10.101.0.0/16 from GatewaySubnet in vnet-hub through 10.100.1.4, but snet-pe in vnet-spoke1 drops replies to 192.168.10.0/24, 192.168.20.0/24 (Azure's default route 192.168.0.0/16 has next hop None).",
    )
  })

  it('is satisfied once the left-out subnet gets the route table', () => {
    const results = runChecks(
      estate(ALL, {
        vnets: (rows) => rows.map((r) => (r.subnet === 'snet-pe' ? { ...r, routeTableId: rows.find((x) => x.subnet === 'snet-app')!.routeTableId } : r)),
      }),
    )
    expect(messages(results, 'route-siblings')).toEqual([])
    // spoke2's own replies to on-prem still learn BGP routes that beat its 0.0.0.0/0.
    expect(messages(results, 'route-symmetry')).toHaveLength(1)
  })
})

describe('NSGs', () => {
  type Rule = { name: string; properties: Record<string, unknown> }
  /** Adds custom rules to an NSG of the sample. */
  const addRules =
    (nsg: string, ...rules: Rule[]) =>
    (rows: Row[]) =>
      rows.map((r) => (r.nsg === nsg ? { ...r, rules: [...(r.rules as Rule[]), ...rules] } : r))
  const rule = (name: string, priority: number, props: Record<string, unknown>): Rule => ({
    name,
    properties: { protocol: 'Tcp', sourcePortRange: '*', destinationAddressPrefix: '*', access: 'Allow', direction: 'Inbound', priority, ...props },
  })

  it('calls a rule with the same action as the one above it redundant', () => {
    const results = runChecks(
      estate(ALL, {
        nsgs: addRules(
          'nsg-hub-shared',
          rule('allow-rdp-from-dc1-a', 150, { sourceAddressPrefix: '192.168.10.0/25', destinationAddressPrefix: '10.100.4.4', destinationPortRange: '3389' }),
        ),
      }),
    )
    expect(messages(results, 'nsg-shadowed')).toContainEqual(
      'info: nsg-hub-shared: allow-rdp-from-dc1-a (150) adds nothing; allow-rdp-from-dc1 (100) already allows all of it.',
    )
  })

  it('does not compare rules with application security groups, or rules only partly covered', () => {
    const results = runChecks(
      estate(ALL, {
        nsgs: addRules(
          'nsg-spoke1-app',
          rule('deny-asg', 106, {
            access: 'Deny',
            sourceAddressPrefix: '10.100.4.4',
            destinationPortRange: '443',
            destinationApplicationSecurityGroups: [{ id: '/x/asg-web' }],
          }),
          rule('deny-https-and-more', 107, { access: 'Deny', sourceAddressPrefix: '10.100.4.4', destinationPortRange: '443-444' }),
        ),
      }),
    )
    expect(messages(results, 'nsg-shadowed')).toHaveLength(1)
  })

  it('flags every port open from the internet, unless a deny above covers it', () => {
    const open = rule('allow-all-internet', 500, { sourceAddressPrefix: 'Internet', destinationPortRange: '*', protocol: '*' })
    const results = runChecks(estate(ALL, { nsgs: addRules('nsg-spoke2-web', open) }))
    expect(messages(results, 'nsg-open-inbound')).toContainEqual('error: nsg-spoke2-web: allow-all-internet (500) allows every port from Internet.')
    const denied = runChecks(
      estate(ALL, {
        nsgs: addRules(
          'nsg-spoke2-web',
          rule('deny-internet', 400, { access: 'Deny', sourceAddressPrefix: '*', destinationPortRange: '*', protocol: '*' }),
          open,
        ),
      }),
    )
    expect(messages(denied, 'nsg-open-inbound')).toEqual(['error: nsg-spoke2-web: allow-ssh-temp (300) allows SSH (22) from *.'])
  })

  it('accepts a subnet whose NICs all have an NSG', () => {
    const pe =
      '/subscriptions/00000000-0000-0000-0000-000000000002/resourcegroups/rg-spoke1-network/providers/microsoft.network/virtualnetworks/vnet-spoke1/subnets/snet-pe'
    const results = runChecks(estate(ALL, { nics: (rows) => rows.map((r) => (r.subnetId === pe ? { ...r, nsgId: '/x/nsg-pe' } : r)) }))
    expect(messages(results, 'nsg-missing')).not.toContainEqual('warning: snet-pe in vnet-spoke1 has no NSG.')
  })
})

describe('private endpoints and DNS', () => {
  const HUB = '/subscriptions/00000000-0000-0000-0000-000000000001/resourcegroups/rg-hub-network/providers/microsoft.network/virtualnetworks/vnet-hub'

  it('flags a rejected connection as an error', () => {
    const reject = (c: unknown) =>
      (c as { properties: Record<string, unknown> }[]).map((x) => ({
        ...x,
        properties: { ...x.properties, privateLinkServiceConnectionState: { status: 'Rejected' } },
      }))
    const results = runChecks(
      estate(ALL, { 'private-endpoints': (rows) => rows.map((r) => (r.endpoint === 'pe-kv-spoke1' ? { ...r, connections: reject(r.connections) } : r)) }),
    )
    expect(messages(results, 'pe-connection')).toContainEqual(
      'error: pe-kv-spoke1 to kv-spoke1-app (vault) is Rejected: no traffic flows until it is approved.',
    )
  })

  it("names the custom DNS server's VNet when that one isn't linked", () => {
    // Drop the hub's link to the vault zone: spoke1 resolves through the resolver in the hub.
    const results = runChecks(
      estate(ALL, { 'private-dns-zones': (rows) => rows.filter((r) => !(r.zone === 'privatelink.vaultcore.azure.net' && r.vnetId === HUB)) }),
    )
    expect(messages(results, 'dns-zone-reach')).toContainEqual(
      "warning: vnet-spoke1 resolves through 10.100.3.4 in vnet-hub, but that VNet isn't linked to privatelink.vaultcore.azure.net: those names resolve to public addresses there.",
    )
  })

  it('counts the records of an unlinked zone', () => {
    const results = runChecks(
      estate(ALL, {
        'private-dns-records': (rows) => [
          ...rows,
          { ...rows[0]!, zone: 'privatelink.blob.core.windows.net', name: 'st1', records: [{ ipv4Address: '10.101.3.4' }] },
        ],
      }),
    )
    expect(messages(results, 'dns-zone-unlinked')).toEqual(["warning: privatelink.blob.core.windows.net is linked to no VNet; its 1 record can't be resolved."])
  })

  it('leaves records outside the imported VNets alone', () => {
    const results = runChecks(
      estate(ALL, { 'private-dns-records': (rows) => rows.map((r) => (r.name === 'old-app' ? { ...r, records: [{ ipv4Address: '192.168.10.20' }] } : r)) }),
    )
    expect(messages(results, 'dns-record-stale')).toEqual([])
  })
})

describe('duplicates', () => {
  it('counts a resource once when the same export is imported twice', () => {
    const files = ALL.flatMap((id) => [load(id), load(id)])
    const twice = buildEstate(files)
    const once = estate()
    expect({ ...twice, imported: [...twice.imported] }).toEqual({ ...once, imported: [...once.imported] })
  })
})
