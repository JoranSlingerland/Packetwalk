/**
 * A large made-up estate, generated in the shape of the query exports: many
 * VNet hubs, each with hundreds of spokes and its own on-prem sites, the hubs
 * peered to each other, and Virtual WAN hubs with spokes and VPN sites. For
 * testing that the tools hold up at a size no hand-written sample reaches.
 *
 * Some spokes are broken on purpose, at fixed intervals:
 * - every 97th spoke of a VNet hub has no peering back from the hub (one-sided);
 * - every 131st spoke's own side is LocalNotInSync;
 * - every 211th spoke uses remote gateways, but the hub doesn't offer transit.
 */
import type { ImportedFile, Row } from '@/core/imports'

export interface LargeOptions {
  vnetHubs: number
  spokesPerHub: number
  sitesPerHub: number
  vwanHubs: number
  spokesPerVwanHub: number
}

export const LARGE_DEFAULTS: LargeOptions = { vnetHubs: 4, spokesPerHub: 300, sitesPerHub: 3, vwanHubs: 3, spokesPerVwanHub: 150 }

const SUB_CONN = '10000000-0000-0000-0000-000000000001'
const subOfSpoke = (k: number) => `20000000-0000-0000-0000-${String(1 + Math.floor(k / 400)).padStart(12, '0')}`
const NET = '/providers/microsoft.network'
const rgId = (sub: string, rg: string) => `/subscriptions/${sub}/resourcegroups/${rg}`
const vnetId = (sub: string, rg: string, name: string) => `${rgId(sub, rg)}${NET}/virtualnetworks/${name}`

/** The k-th spoke's /24 in 10.16.0.0 and up: room for 60,000 spokes. */
const spokeSpace = (k: number) => `10.${16 + Math.floor(k / 256)}.${k % 256}.0/24`
const guid = (n: number) => `6f0c2b1a-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

function file(queryId: string, rows: Row[]): ImportedFile {
  return { id: `large-${queryId}`, name: `large-${queryId}.json`, queryId, format: 'json', importedAt: '2026-12-07T00:00:00.000Z', rows, warnings: [] }
}

function vnetRows(sub: string, rg: string, name: string, space: string, subnets: [string, string][]): Row[] {
  return subnets.map(([subnet, prefix]) => ({
    vnet: name,
    vnetId: vnetId(sub, rg, name),
    resourceGroup: rg,
    subscriptionId: sub,
    location: 'westeurope',
    addressSpace: [space],
    dnsServers: [],
    subnet,
    subnetPrefix: prefix,
    subnetPrefixes: null,
    nsgId: '',
    routeTableId: '',
    natGatewayId: '',
    delegations: [],
  }))
}

function peeringRow(from: { sub: string; rg: string; name: string }, peering: string, remoteId: string, remoteSpace: string, flags: Partial<Row> = {}): Row {
  return {
    vnet: from.name,
    vnetId: vnetId(from.sub, from.rg, from.name),
    resourceGroup: from.rg,
    subscriptionId: from.sub,
    peering,
    remoteVnetId: remoteId,
    remoteAddressSpace: [remoteSpace],
    state: 'Connected',
    syncLevel: 'FullyInSync',
    allowVnetAccess: true,
    allowForwardedTraffic: true,
    allowGatewayTransit: false,
    useRemoteGateways: false,
    ...flags,
  }
}

export function largeEstateFiles(options: Partial<LargeOptions> = {}): ImportedFile[] {
  const o = { ...LARGE_DEFAULTS, ...options }
  const vnets: Row[] = []
  const peerings: Row[] = []
  const hybrid: Row[] = []
  const vwanHubs: Row[] = []
  const vwanSites: Row[] = []
  const vwanGateways: Row[] = []
  let k = 0
  let siteNo = 0

  const hubs = Array.from({ length: o.vnetHubs }, (_, i) => ({ sub: SUB_CONN, rg: `rg-hub${i + 1}`, name: `vnet-hub${i + 1}`, space: `10.0.${i}.0/24` }))
  for (const [i, hub] of hubs.entries()) {
    vnets.push(
      ...vnetRows(hub.sub, hub.rg, hub.name, hub.space, [
        ['GatewaySubnet', `10.0.${i}.0/27`],
        ['snet-shared', `10.0.${i}.64/26`],
      ]),
    )
    const gw = `${rgId(hub.sub, hub.rg)}${NET}/virtualnetworkgateways/vgw-hub${i + 1}`
    hybrid.push({ name: `vgw-hub${i + 1}`, kind: 'virtualnetworkgateways', id: gw, subnetId: `${vnetId(hub.sub, hub.rg, hub.name)}/subnets/gatewaysubnet`, addressPrefixes: null, gatewayId: '', localGatewayId: '' })
    for (let s = 0; s < o.sitesPerHub; s++, siteNo++) {
      const lgw = `${rgId(hub.sub, hub.rg)}${NET}/localnetworkgateways/lgw-site${siteNo + 1}`
      hybrid.push(
        { name: `lgw-site${siteNo + 1}`, kind: 'localnetworkgateways', id: lgw, subnetId: '', addressPrefixes: [`172.16.${siteNo}.0/24`], gatewayId: '', localGatewayId: '' },
        { name: `cn-site${siteNo + 1}`, kind: 'connections', id: `${rgId(hub.sub, hub.rg)}${NET}/connections/cn-site${siteNo + 1}`, subnetId: '', addressPrefixes: null, gatewayId: gw, localGatewayId: lgw },
      )
    }
    // Hubs peer with each other, in both directions.
    for (const [j, other] of hubs.entries())
      if (j !== i) peerings.push(peeringRow(hub, `${hub.name}-to-${other.name}`, vnetId(other.sub, other.rg, other.name), other.space))

    for (let n = 0; n < o.spokesPerHub; n++, k++) {
      const spoke = { sub: subOfSpoke(k), rg: `rg-spoke${k + 1}`, name: `vnet-spoke${k + 1}`, space: spokeSpace(k) }
      vnets.push(...vnetRows(spoke.sub, spoke.rg, spoke.name, spoke.space, [['snet-app', spoke.space]]))
      const noTransit = (k + 1) % 211 === 0
      if ((k + 1) % 97 !== 0)
        peerings.push(peeringRow(hub, `${hub.name}-to-${spoke.name}`, vnetId(spoke.sub, spoke.rg, spoke.name), spoke.space, { allowGatewayTransit: !noTransit }))
      peerings.push(
        peeringRow(spoke, `${spoke.name}-to-${hub.name}`, vnetId(hub.sub, hub.rg, hub.name), hub.space, {
          useRemoteGateways: true,
          ...((k + 1) % 131 === 0 && { syncLevel: 'LocalNotInSync' }),
        }),
      )
    }
  }

  const WAN = `${rgId(SUB_CONN, 'rg-vwan')}${NET}/virtualwans/vwan-large`
  for (let i = 0; i < o.vwanHubs; i++) {
    const hub = `vhub${i + 1}`
    const hubId = `${rgId(SUB_CONN, 'rg-vwan')}${NET}/virtualhubs/${hub}`
    const vpngw = `${rgId(SUB_CONN, 'rg-vwan')}${NET}/vpngateways/vpngw-${hub}`
    vwanHubs.push({
      hub,
      hubId,
      resourceGroup: 'rg-vwan',
      subscriptionId: SUB_CONN,
      location: 'northeurope',
      wan: 'vwan-large',
      wanId: WAN,
      wanType: 'Standard',
      branchToBranch: true,
      addressPrefix: `10.1.${i * 2}.0/23`,
      sku: 'Standard',
      routingState: 'Provisioned',
      routingPreference: 'ExpressRoute',
      routerAsn: 65515,
      routerIps: [],
      vpnGatewayId: vpngw,
      expressRouteGatewayId: '',
      p2sGatewayId: '',
      firewallId: i === 0 ? `${rgId(SUB_CONN, 'rg-vwan')}${NET}/azurefirewalls/afw-${hub}` : '',
      securityProvider: '',
      staticRoutes: [],
    })
    const connections: Row[] = []
    for (let s = 0; s < o.sitesPerHub; s++, siteNo++) {
      const siteId = `${rgId(SUB_CONN, 'rg-vwan')}${NET}/vpnsites/site-branch${siteNo + 1}`
      vwanSites.push({ site: `site-branch${siteNo + 1}`, siteId, resourceGroup: 'rg-vwan', subscriptionId: SUB_CONN, location: 'northeurope', wanId: WAN, addressPrefixes: [`172.16.${siteNo}.0/24`] })
      connections.push({ name: `cn-site-branch${siteNo + 1}`, properties: { remoteVpnSite: { id: siteId }, connectionStatus: 'Connected' } })
    }
    vwanGateways.push({ gateway: `vpngw-${hub}`, kind: 'vpngateways', gatewayId: vpngw, resourceGroup: 'rg-vwan', subscriptionId: SUB_CONN, location: 'northeurope', hubId, vpnConnections: connections })
    for (let n = 0; n < o.spokesPerVwanHub; n++, k++) {
      const spoke = { sub: subOfSpoke(k), rg: `rg-spoke${k + 1}`, name: `vnet-spoke${k + 1}`, space: spokeSpace(k) }
      vnets.push(...vnetRows(spoke.sub, spoke.rg, spoke.name, spoke.space, [['snet-app', spoke.space]]))
      // vWAN connects a spoke with a one-sided peering to the hub's managed VNet.
      const managed = `/subscriptions/11111111-2222-3333-4444-555555555555/resourcegroups/rg_${hub}_${guid(i)}${NET}/virtualnetworks/hv_${hub}_${guid(i)}`
      peerings.push(peeringRow(spoke, `RemoteVnetToHubPeering_${guid(k)}`, managed, `10.1.${i * 2}.0/23`, { useRemoteGateways: true }))
    }
  }

  return [
    file('vnets', vnets),
    file('peerings', peerings),
    file('hybrid', hybrid),
    file('vwan-hubs', vwanHubs),
    file('vwan-sites', vwanSites),
    file('vwan-gateways', vwanGateways),
  ]
}
