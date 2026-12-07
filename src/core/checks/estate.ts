/**
 * The estate as the checks see it, built from imported query results (the
 * normalized rows of src/core/imports): VNets with their subnets, peerings,
 * NIC addresses, on-prem ranges, vWAN hubs, gateways and firewalls. IDs are
 * lower case, as the queries write them, so they compare directly.
 */
import { tryParseCidr, type Cidr } from '../ip'
import type { ImportedFile, Row } from '../imports'
import type { Route } from '../model/route'
import { parseArgRouteTables } from '../parsers/arg-route-tables'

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
  /** The remote address space as this side knows it (stale while out of sync). */
  remoteSpaces: Cidr[]
  state: string
  syncLevel: string
  allowForwardedTraffic: boolean
  allowGatewayTransit: boolean
  useRemoteGateways: boolean
}

export interface NicAddress {
  nicId: string
  nic: string
  /** The IP configuration's ID, as load balancer backend pools list it. */
  ipConfigId: string
  ip: string
  subnetId: string
  ipForwarding: boolean
  /** The NSG on the NIC itself, if any. */
  nsgId: string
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
  /** The Virtual WAN it belongs to, and its type: Standard WAN hubs reach each other. */
  wanId: string
  wan: string
  wanType: string
  /** Azure Firewall in the hub (a secured hub), if any. */
  firewallId: string
}

/** A vWAN hub's VPN gateway connected to a VPN site. */
export interface VwanSiteLink {
  hubId: string
  siteId: string
  status: string
}

export interface VnetGateway {
  id: string
  name: string
  vnetId: string
}

export interface RouteTable {
  id: string
  name: string
  disableBgp: boolean
  routes: Route[]
}

/** A load balancer frontend with a private IP: what a UDR can point at. */
export interface LbFrontend {
  lbId: string
  lb: string
  frontendId: string
  ip: string
  /** Load-balancing rules on this frontend. */
  rules: number
  /** An HA ports rule (all protocols, port 0) forwards everything, as an NVA needs. */
  haPorts: boolean
  /** IP configuration IDs in the backend pools its rules send to. */
  backends: string[]
}

export interface NsgRule {
  name: string
  priority: number
  direction: 'Inbound' | 'Outbound'
  access: 'Allow' | 'Deny'
  /** Tcp, Udp, Icmp, Esp, Ah or *. */
  protocol: string
  /** Prefixes, addresses or service tags; "*" for any. */
  sources: string[]
  sourcePorts: string[]
  destinations: string[]
  destinationPorts: string[]
  /** Uses application security groups, which the imports can't resolve to addresses. */
  usesAsgs: boolean
  /** One of the six rules Azure adds to every NSG. */
  isDefault: boolean
}

export interface Nsg {
  id: string
  name: string
  rules: NsgRule[]
  subnetIds: string[]
  nicIds: string[]
}

export interface PrivateEndpoint {
  id: string
  name: string
  subnetId: string
  /** The target service, e.g. a key vault's resource ID. */
  targets: { id: string; groupIds: string[]; status: string; manual: boolean }[]
  /** Addresses from the endpoint's DNS configs, the names it should resolve to. */
  dns: { fqdn: string; ips: string[] }[]
}

export interface DnsZone {
  id: string
  name: string
  /** Lower-case IDs of the VNets linked to the zone. */
  links: string[]
}

export interface DnsRecord {
  zone: string
  name: string
  ips: string[]
}

export interface Connection {
  gatewayId: string
  localGatewayId: string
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
  routeTables: RouteTable[]
  frontends: LbFrontend[]
  connections: Connection[]
  vwanSiteLinks: VwanSiteLink[]
  nsgs: Nsg[]
  endpoints: PrivateEndpoint[]
  zones: DnsZone[]
  records: DnsRecord[]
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
    remoteSpaces: cidrs(list(r.remoteAddressSpace), `Peering ${text(r.peering)} on ${text(r.vnet)}`),
    state: text(r.state),
    syncLevel: text(r.syncLevel),
    allowForwardedTraffic: r.allowForwardedTraffic === true,
    allowGatewayTransit: r.allowGatewayTransit === true,
    useRemoteGateways: r.useRemoteGateways === true,
  }))

  const nics: NicAddress[] = unique(rows('nics'), (r) => `${text(r.nicId)}/${text(r.ipConfig)}`)
    .filter((r) => text(r.privateIp))
    .map((r) => ({
      nicId: text(r.nicId),
      nic: text(r.nic),
      ipConfigId: `${text(r.nicId)}/ipconfigurations/${text(r.ipConfig).toLowerCase()}`,
      ip: text(r.privateIp),
      subnetId: text(r.subnetId),
      ipForwarding: r.ipForwarding === true,
      nsgId: text(r.nsgId),
    }))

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

  const idOf = (v: unknown) => text((v as { id?: unknown } | null)?.id).toLowerCase()

  const hubs: Hub[] = unique(rows('vwan-hubs'), (r) => text(r.hubId)).map((r) => ({
    id: text(r.hubId),
    name: text(r.hub),
    prefixes: text(r.addressPrefix) ? cidrs([text(r.addressPrefix)], `vWAN hub ${text(r.hub)}`) : [],
    wanId: text(r.wanId).toLowerCase(),
    wan: text(r.wan),
    wanType: text(r.wanType),
    firewallId: text(r.firewallId),
  }))

  // Each VPN connection names its site; the gateway row names its hub.
  const vwanSiteLinks: VwanSiteLink[] = unique(
    rows('vwan-gateways').flatMap((r) =>
      list(r.vpnConnections).map((c) => {
        const p = (c as { properties?: Record<string, unknown> })?.properties ?? {}
        return {
          hubId: text(r.hubId).toLowerCase(),
          siteId: idOf(p.remoteVpnSite),
          status: text(p.connectionStatus),
        }
      }),
    ),
    (l) => `${l.hubId}|${l.siteId}`,
  ).filter((l) => l.hubId && l.siteId)

  const gateways: VnetGateway[] = hybrid
    .filter((r) => text(r.kind) === 'virtualnetworkgateways' && text(r.subnetId))
    .map((r) => ({ id: text(r.id), name: text(r.name), vnetId: vnetOf(text(r.subnetId)) }))

  const firewalls: FirewallAddress[] = unique(rows('firewalls'), (r) => `${text(r.firewallId)}/${text(r.privateIp)}`)
    .filter((r) => text(r.privateIp))
    .map((r) => ({ id: text(r.firewallId), name: text(r.firewall), ip: text(r.privateIp), subnetId: text(r.subnetId) }))

  const parsed = parseArgRouteTables(
    unique(rows('route-tables'), (r) => `${text(r.subscriptionId)}/${text(r.resourceGroup)}/${text(r.routeTable)}/${text(r.routeName)}`),
  )
  problems.push(...parsed.warnings.map((w) => `Route tables${w.row ? `, row ${w.row}` : ''}: ${w.message}`))
  const routeTables: RouteTable[] = parsed.items.map((t) => ({
    id: `/subscriptions/${t.subscriptionId}/resourcegroups/${t.resourceGroup}/providers/microsoft.network/routetables/${t.name}`.toLowerCase(),
    name: t.name,
    disableBgp: t.disableBgpRoutePropagation,
    routes: t.routes,
  }))

  const frontends: LbFrontend[] = unique(rows('load-balancers'), (r) => text(r.frontendId))
    .filter((r) => text(r.privateIp))
    .map((r) => {
      const rules = list(r.rules).map((x) => (x as { properties?: Record<string, unknown> })?.properties ?? {})
      const mine = rules.filter((p) => idOf(p.frontendIPConfiguration) === text(r.frontendId))
      const pools = new Set(mine.map((p) => idOf(p.backendAddressPool)))
      const backends = list(r.backendPools)
        .filter((p) => pools.has(idOf(p)))
        .flatMap((p) => list((p as { properties?: { backendIPConfigurations?: unknown } })?.properties?.backendIPConfigurations).map(idOf))
      return {
        lbId: text(r.loadBalancerId),
        lb: text(r.loadBalancer),
        frontendId: text(r.frontendId),
        ip: text(r.privateIp),
        rules: mine.length,
        haPorts: mine.some((p) => text(p.protocol).toLowerCase() === 'all' && Number(p.frontendPort) === 0),
        backends,
      }
    })

  const connections: Connection[] = hybrid
    .filter((r) => text(r.kind) === 'connections' && text(r.gatewayId))
    .map((r) => ({ gatewayId: text(r.gatewayId), localGatewayId: text(r.localGatewayId) }))

  // ARM writes a single value or a list, never both: take whichever is there.
  const either = (p: Record<string, unknown>, one: string, many: string) => {
    const l = list(p[many]).filter((x): x is string => typeof x === 'string')
    return l.length ? l : text(p[one]) ? [text(p[one])] : []
  }
  const rule = (x: unknown, isDefault: boolean): NsgRule => {
    const p = ((x as { properties?: unknown })?.properties ?? {}) as Record<string, unknown>
    return {
      name: text((x as { name?: unknown })?.name),
      priority: Number(p.priority),
      direction: text(p.direction).toLowerCase() === 'outbound' ? 'Outbound' : 'Inbound',
      access: text(p.access).toLowerCase() === 'deny' ? 'Deny' : 'Allow',
      protocol: text(p.protocol) || '*',
      sources: either(p, 'sourceAddressPrefix', 'sourceAddressPrefixes'),
      sourcePorts: either(p, 'sourcePortRange', 'sourcePortRanges'),
      destinations: either(p, 'destinationAddressPrefix', 'destinationAddressPrefixes'),
      destinationPorts: either(p, 'destinationPortRange', 'destinationPortRanges'),
      usesAsgs: list(p.sourceApplicationSecurityGroups).length > 0 || list(p.destinationApplicationSecurityGroups).length > 0,
      isDefault,
    }
  }
  const nsgs: Nsg[] = unique(rows('nsgs'), (r) => text(r.nsgId)).map((r) => ({
    id: text(r.nsgId),
    name: text(r.nsg),
    rules: [...list(r.rules).map((x) => rule(x, false)), ...list(r.defaultRules).map((x) => rule(x, true))],
    subnetIds: list(r.subnets).map(idOf),
    nicIds: list(r.nics).map(idOf),
  }))

  const props = (x: unknown) => ((x as { properties?: unknown })?.properties ?? {}) as Record<string, unknown>
  const endpoints: PrivateEndpoint[] = unique(rows('private-endpoints'), (r) => text(r.endpointId)).map((r) => {
    const target = (manual: boolean) => (c: unknown) => {
      const p = props(c)
      return {
        id: text(p.privateLinkServiceId).toLowerCase(),
        groupIds: list(p.groupIds).map(text),
        status: text((p.privateLinkServiceConnectionState as { status?: unknown } | undefined)?.status),
        manual,
      }
    }
    return {
      id: text(r.endpointId),
      name: text(r.endpoint),
      subnetId: text(r.subnetId),
      targets: [...list(r.connections).map(target(false)), ...list(r.manualConnections).map(target(true))],
      dns: list(r.dnsConfigs).map((d) => {
        const c = (d ?? {}) as Record<string, unknown>
        return { fqdn: text(c.fqdn), ips: list(c.ipAddresses).map(text).filter(Boolean) }
      }),
    }
  })

  const zones = new Map<string, DnsZone>()
  for (const r of rows('private-dns-zones')) {
    const z = zones.get(text(r.zoneId)) ?? { id: text(r.zoneId), name: text(r.zone), links: [] }
    if (text(r.vnetId) && !z.links.includes(text(r.vnetId))) z.links.push(text(r.vnetId))
    zones.set(z.id, z)
  }

  const records: DnsRecord[] = unique(rows('private-dns-records'), (r) => `${text(r.subscriptionId)}/${text(r.zone)}/${text(r.name)}`.toLowerCase()).map(
    (r) => ({
      zone: text(r.zone),
      name: text(r.name),
      ips: list(r.records)
        .map((a) => text((a as { ipv4Address?: unknown })?.ipv4Address))
        .filter(Boolean),
    }),
  )

  return {
    imported: new Set(files.map((f) => f.queryId)),
    vnets: [...vnets.values()],
    peerings,
    nics,
    sites,
    hubs,
    gateways,
    firewalls,
    routeTables,
    frontends,
    connections,
    vwanSiteLinks,
    nsgs,
    endpoints,
    zones: [...zones.values()],
    records,
    problems,
  }
}
