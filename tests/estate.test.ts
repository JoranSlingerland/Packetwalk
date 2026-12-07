import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { containsCidr, containsIp, overlaps, parseCidr, parseIp } from '@/core/ip'
import { parseArgRouteTables } from '@/core/parsers/arg-route-tables'
import { QUERIES } from '@/tools/queries/library'
import { DNS_RESOURCES, HUB_MANAGED_VNET, NETWORK_RESOURCES, RESOURCES, type ArmResource } from './corpus/estate/estate'
import { cliOutput, PROJECTIONS } from './corpus/estate/project'

/**
 * The synthetic estate in tests/corpus/estate: the queries' mirrors give the
 * queries' columns, the estate hangs together, and each query's result is
 * kept in tests/corpus/estate/exports/<query>.json for the importer's tests
 * and the app's samples. Run `npx vitest run tests/estate.test.ts -u` after
 * changing the estate or a query to rewrite those files.
 */

const lower = (s: string) => s.toLowerCase()
const ofType = (type: string) => RESOURCES.filter((r) => r.type === type)
const props = <T>(r: { properties: unknown }) => r.properties as T

interface Subnet {
  id: string
  name: string
  properties: { addressPrefix?: string; addressPrefixes?: string[]; networkSecurityGroup?: { id: string }; routeTable?: { id: string } }
}
const vnets = ofType('microsoft.network/virtualnetworks')
const subnets = vnets.flatMap((v) => props<{ subnets: Subnet[] }>(v).subnets.map((s) => ({ vnet: v, s })))
const prefixesOf = (s: Subnet) => s.properties.addressPrefixes ?? [s.properties.addressPrefix!]

describe('estate queries', () => {
  it('has a mirror for every query, and a query for every mirror', () => {
    expect(Object.keys(PROJECTIONS).sort()).toEqual(QUERIES.map((q) => q.id).sort())
  })

  for (const q of QUERIES) {
    describe(`query ${q.id}`, () => {
      const rows = PROJECTIONS[q.id]!()

      it('gives rows with exactly the query columns, in order', () => {
        expect(rows.length).toBeGreaterThan(0)
        for (const row of rows) expect(Object.keys(row)).toEqual(q.columns)
      })

      it('matches its export file', async () => {
        await expect(`${JSON.stringify(cliOutput(rows), null, 2)}\n`).toMatchFileSnapshot(`./corpus/estate/exports/${q.id}.json`)
      })
    })
  }
})

describe('estate consistency', () => {
  const all: ArmResource[] = [...RESOURCES, ...NETWORK_RESOURCES, ...DNS_RESOURCES]
  const known = new Set([...all.map((r) => lower(r.id)), ...subnets.map(({ s }) => lower(s.id))])

  it('resolves every reference to a network resource in the estate', () => {
    const refs = JSON.stringify(all)
      .match(/"id":"[^"]+"/g)!
      .map((m) => lower(m.slice(6, -1)))
    // Only whole resources and subnets; child items (rules, ipConfigurations ...) carry their own ids.
    const network = refs.filter((r) =>
      /microsoft\.network\/(virtualnetworks|networksecuritygroups|routetables|networkinterfaces|privateendpoints|virtualnetworkgateways|localnetworkgateways|firewallpolicies|azurefirewalls|virtualwans|virtualhubs|vpngateways|expressroutegateways|vpnsites|loadbalancers)\/[^/]+(\/subnets\/[^/]+)?$/.test(
        r,
      ),
    )
    // The vWAN hub's own VNet is Microsoft's, outside the estate, as it would be in a real export.
    expect(network.filter((r) => !known.has(r))).toEqual([lower(HUB_MANAGED_VNET)])
  })

  it('keeps subnets inside their VNet, without overlaps', () => {
    for (const v of vnets) {
      const space = props<{ addressSpace: { addressPrefixes: string[] } }>(v).addressSpace.addressPrefixes.map(parseCidr)
      const mine = subnets.filter((x) => x.vnet === v).flatMap(({ s }) => prefixesOf(s).map(parseCidr))
      for (const c of mine) expect(space.some((sp) => containsCidr(sp, c))).toBe(true)
      for (const [i, a] of mine.entries()) for (const b of mine.slice(i + 1)) expect(overlaps(a, b)).toBe(false)
    }
  })

  it('gives each NIC addresses inside its subnet', () => {
    for (const nic of ofType('microsoft.network/networkinterfaces')) {
      for (const c of props<{ ipConfigurations: { properties: { privateIPAddress: string; subnet: { id: string } } }[] }>(nic).ipConfigurations) {
        const sub = subnets.find(({ s }) => lower(s.id) === lower(c.properties.subnet.id))!
        expect(prefixesOf(sub.s).some((p) => containsIp(parseCidr(p), parseIp(c.properties.privateIPAddress)))).toBe(true)
      }
    }
  })

  it('records NSG and route table attachments on both sides', () => {
    const pairs = (type: string, key: 'networkSecurityGroup' | 'routeTable') => ({
      fromSubnets: subnets.flatMap(({ s }) => (s.properties[key] ? [`${lower(s.properties[key].id)} ${lower(s.id)}`] : [])).sort(),
      fromOwner: ofType(type)
        .flatMap((r) => (props<{ subnets?: { id: string }[] }>(r).subnets ?? []).map((s) => `${lower(r.id)} ${lower(s.id)}`))
        .sort(),
    })
    const nsg = pairs('microsoft.network/networksecuritygroups', 'networkSecurityGroup')
    expect(nsg.fromOwner).toEqual(nsg.fromSubnets)
    const rt = pairs('microsoft.network/routetables', 'routeTable')
    expect(rt.fromOwner).toEqual(rt.fromSubnets)
  })

  it('peers both ways', () => {
    const peerings = PROJECTIONS.peerings!()
    const inEstate = new Set(peerings.map((p) => p.vnetId))
    for (const p of peerings.filter((x) => inEstate.has(x.remoteVnetId)))
      expect(peerings.some((back) => back.vnetId === p.remoteVnetId && back.remoteVnetId === p.vnetId)).toBe(true)
  })

  it('has every route of the older route table corpus case', () => {
    const corpus = JSON.parse(readFileSync(join(import.meta.dirname, 'corpus/arg-route-tables/hub-spoke-estate/input.json'), 'utf8')) as {
      data: Record<string, unknown>[]
    }
    // That case was written by hand with null for some missing next hops; Resource Graph's tostring gives "".
    const norm = (rows: Record<string, unknown>[]) => rows.map((r) => JSON.stringify({ ...r, nextHopIp: r.nextHopIp ?? '' })).sort()
    expect(norm(PROJECTIONS['route-tables']!())).toEqual(expect.arrayContaining(norm(corpus.data)))
  })

  it('reads cleanly with the route table parser', () => {
    const { items, warnings } = parseArgRouteTables(cliOutput(PROJECTIONS['route-tables']!()))
    expect(warnings).toEqual([])
    expect(items.map((t) => [t.name, t.routes.length])).toEqual([
      ['rt-spoke1', 1],
      ['rt-spoke2', 5],
      ['rt-hub-gateway', 3],
      ['rt-hub-azfw', 2],
      ['rt-hub-shared', 2],
      ['rt-unused', 0],
    ])
  })

  it('builds in the findings it promises', () => {
    const space = (name: string) => vnets.find((v) => v.name === name)!.properties as { addressSpace: { addressPrefixes: string[] } }
    expect(overlaps(parseCidr(space('vnet-legacy').addressSpace.addressPrefixes[0]!), parseCidr('10.101.0.0/16'))).toBe(true)
    expect(PROJECTIONS.peerings!().find((p) => p.peering === 'spoke2-to-hub')!.syncLevel).toBe('LocalNotInSync')
    expect(PROJECTIONS['private-dns-zones']!().find((z) => z.zone === 'privatelink.blob.core.windows.net')!.link).toBeNull()
    const nicIps = new Set(PROJECTIONS.nics!().map((n) => n.privateIp))
    expect(nicIps.has('10.101.3.9')).toBe(false)
    expect(PROJECTIONS['private-dns-records']!().some((r) => JSON.stringify(r.records).includes('10.101.3.9'))).toBe(true)
  })

  it('ties the Virtual WAN together', () => {
    const hub = PROJECTIONS['vwan-hubs']!()[0]!
    expect(hub).toMatchObject({ hub: 'vhub-neu', wan: 'vwan-corp', wanType: 'Standard', addressPrefix: '10.200.0.0/23' })
    const gateways = PROJECTIONS['vwan-gateways']!()
    expect(gateways.map((g) => [g.kind, g.gatewayId])).toEqual([
      ['vpngateways', hub.vpnGatewayId],
      ['expressroutegateways', hub.expressRouteGatewayId],
    ])
    expect(gateways.every((g) => g.hubId === hub.hubId)).toBe(true)
    const links = PROJECTIONS['vwan-sites']!()
    expect(links.map((l) => l.siteLink)).toEqual(['link-isp1', 'link-isp2'])
    expect(links.every((l) => l.wanId === hub.wanId)).toBe(true)
    // A secured hub's firewall: no subnet, its IP from the hub.
    const fw = PROJECTIONS.firewalls!().find((f) => f.firewallId === hub.firewallId)!
    expect(fw).toMatchObject({ hubId: hub.hubId, privateIp: '10.200.0.132', subnetId: '' })
    expect(containsIp(parseCidr(hub.addressPrefix as string), parseIp(fw.privateIp as string))).toBe(true)
    // The spoke's peering to the hub's own VNet carries the hub's range.
    const spoke3 = PROJECTIONS.peerings!().find((p) => p.vnet === 'vnet-spoke3')!
    expect(spoke3).toMatchObject({ remoteVnetId: lower(HUB_MANAGED_VNET), remoteAddressSpace: ['10.200.0.0/23'], useRemoteGateways: true })
  })
})
