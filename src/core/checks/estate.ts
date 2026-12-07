/**
 * The estate as the checks see it, built from imported query results (the
 * normalized rows of src/core/imports): VNets with their subnets, peerings,
 * NIC addresses, on-prem ranges, vWAN hubs, gateways and firewalls. IDs are
 * lower case, as the queries write them, so they compare directly.
 */
import { tryParseCidr, type Cidr } from '../ip'
import type { ImportedFile, Row } from '../imports'

export interface Subnet {
  id: string
  name: string
  vnetId: string
  prefixes: Cidr[]
  /** Delegated services, e.g. Microsoft.Network/dnsResolvers. */
  delegations: string[]
  nsgId: string
  routeTableId: string
}

export interface Vnet {
  id: string
  name: string
  resourceGroup: string
  subscriptionId: string
  spaces: Cidr[]
  dnsServers: string[]
  subnets: Subnet[]
}

export interface Peering {
  vnetId: string
  vnet: string
  name: string
  remoteVnetId: string
  state: string
  syncLevel: string
  allowForwardedTraffic: boolean
  allowGatewayTransit: boolean
  useRemoteGateways: boolean
}

export interface NicAddress {
  nicId: string
  nic: string
  ip: string
  subnetId: string
  ipForwarding: boolean
}

/** An on-prem range holder: a local network gateway or a vWAN VPN site. */
export interface Site {
  id: string
  name: string
  kind: 'local network gateway' | 'VPN site'
  prefixes: Cidr[]
}

export interface Hub {
  id: string
  name: string
  prefixes: Cidr[]
}

export interface VnetGateway {
  id: string
  name: string
  vnetId: string
}

export interface FirewallAddress {
  id: string
  name: string
  ip: string
  subnetId: string
}

export interface Estate {
  /** The queries with at least one imported file. */
  imported: Set<string>
  vnets: Vnet[]
  peerings: Peering[]
  nics: NicAddress[]
  sites: Site[]
  hubs: Hub[]
  gateways: VnetGateway[]
  firewalls: FirewallAddress[]
  /** Values that could not be read, such as a prefix that is no CIDR. */
  problems: string[]
}

const text = (v: unknown) => (typeof v === 'string' ? v : '')
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
/** The first of each key: the same resource from two files (a re-download, overlapping pages) counts once. */
function unique<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>()
  return items.filter((t) => {
    const k = key(t)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** The VNet an ID inside it belongs to: a subnet's ID without "/subnets/...". */
export const vnetOf = (id: string) => id.split('/subnets/')[0]!

export function buildEstate(files: ImportedFile[]): Estate {
  const rows = (queryId: string): Row[] => files.filter((f) => f.queryId === queryId).flatMap((f) => f.rows)
  const problems: string[] = []
  const cidrs = (values: unknown[], where: string): Cidr[] =>
    values.flatMap((v) => {
      const c = typeof v === 'string' ? tryParseCidr(v) : undefined
      if (!c) problems.push(`${where}: ${JSON.stringify(v)} is not an address prefix`)
      return c ? [c] : []
    })

  const vnets = new Map<string, Vnet>()
  for (const r of rows('vnets')) {
    const id = text(r.vnetId)
    let vnet = vnets.get(id)
    if (!vnet) {
      vnet = {
        id,
        name: text(r.vnet),
        resourceGroup: text(r.resourceGroup),
        subscriptionId: text(r.subscriptionId),
        spaces: cidrs(list(r.addressSpace), `VNet ${text(r.vnet)}`),
        dnsServers: list(r.dnsServers).filter((d): d is string => typeof d === 'string'),
        subnets: [],
      }
      vnets.set(id, vnet)
    }
    const name = text(r.subnet)
    if (!name || vnet.subnets.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue
    const prefixes = text(r.subnetPrefix) ? [text(r.subnetPrefix)] : list(r.subnetPrefixes)
    vnet.subnets.push({
      id: `${id}/subnets/${name.toLowerCase()}`,
      name,
      vnetId: id,
      prefixes: cidrs(prefixes, `Subnet ${name} in ${vnet.name}`),
      delegations: list(r.delegations).map((d) => text((d as { properties?: { serviceName?: unknown } })?.properties?.serviceName)),
      nsgId: text(r.nsgId),
      routeTableId: text(r.routeTableId),
    })
  }

  const peerings: Peering[] = unique(rows('peerings'), (r) => `${text(r.vnetId)}/${text(r.peering)}`).map((r) => ({
    vnetId: text(r.vnetId),
    vnet: text(r.vnet),
    name: text(r.peering),
    remoteVnetId: text(r.remoteVnetId),
    state: text(r.state),
    syncLevel: text(r.syncLevel),
    allowForwardedTraffic: r.allowForwardedTraffic === true,
    allowGatewayTransit: r.allowGatewayTransit === true,
    useRemoteGateways: r.useRemoteGateways === true,
  }))

  const nics: NicAddress[] = unique(rows('nics'), (r) => `${text(r.nicId)}/${text(r.ipConfig)}`)
    .filter((r) => text(r.privateIp))
    .map((r) => ({ nicId: text(r.nicId), nic: text(r.nic), ip: text(r.privateIp), subnetId: text(r.subnetId), ipForwarding: r.ipForwarding === true }))

  const hybrid = unique(rows('hybrid'), (r) => text(r.id))
  const sites: Site[] = hybrid
    .filter((r) => text(r.kind) === 'localnetworkgateways')
    .map((r) => ({
      id: text(r.id),
      name: text(r.name),
      kind: 'local network gateway' as const,
      prefixes: cidrs(list(r.addressPrefixes), `Local network gateway ${text(r.name)}`),
    }))
  // A VPN site comes once per link; its address space once is enough.
  const vpnSites = new Map<string, Site>()
  for (const r of rows('vwan-sites'))
    if (!vpnSites.has(text(r.siteId)))
      vpnSites.set(text(r.siteId), {
        id: text(r.siteId),
        name: text(r.site),
        kind: 'VPN site',
        prefixes: cidrs(list(r.addressPrefixes), `VPN site ${text(r.site)}`),
      })
  sites.push(...vpnSites.values())

  const hubs: Hub[] = unique(rows('vwan-hubs'), (r) => text(r.hubId)).map((r) => ({
    id: text(r.hubId),
    name: text(r.hub),
    prefixes: text(r.addressPrefix) ? cidrs([text(r.addressPrefix)], `vWAN hub ${text(r.hub)}`) : [],
  }))

  const gateways: VnetGateway[] = hybrid
    .filter((r) => text(r.kind) === 'virtualnetworkgateways' && text(r.subnetId))
    .map((r) => ({ id: text(r.id), name: text(r.name), vnetId: vnetOf(text(r.subnetId)) }))

  const firewalls: FirewallAddress[] = unique(rows('firewalls'), (r) => `${text(r.firewallId)}/${text(r.privateIp)}`)
    .filter((r) => text(r.privateIp))
    .map((r) => ({ id: text(r.firewallId), name: text(r.firewall), ip: text(r.privateIp), subnetId: text(r.subnetId) }))

  return {
    imported: new Set(files.map((f) => f.queryId)),
    vnets: [...vnets.values()],
    peerings,
    nics,
    sites,
    hubs,
    gateways,
    firewalls,
    problems,
  }
}
