/**
 * Topology: the imported VNets with their peerings, vWAN hubs and on-prem
 * sites, laid out hub-and-spoke for a diagram. Each peering pair carries the
 * problems in its flags, read from both sides.
 */
import type { Estate, Peering, Vnet } from '../checks/estate'
import { formatCidr } from '../ip'

export type NodeKind = 'vnet' | 'external' | 'vwan-hub' | 'site'
export type Severity = 'error' | 'warning'

export interface TopoNode {
  id: string
  kind: NodeKind
  name: string
  /** Address spaces, prefixes or the hub's range, as text. */
  spaces: string[]
  /** For a VNet: whether it has a VPN or ExpressRoute gateway. */
  gateway: boolean
  /** For a VNet: the NVAs (NICs with IP forwarding) and firewalls in it. */
  forwarders: string[]
  vnet?: Vnet
  x: number
  y: number
}

export interface Issue {
  severity: Severity
  text: string
}

export interface TopoEdge {
  id: string
  a: string
  b: string
  kind: 'peering' | 'vpn'
  /** The peering on a's side and on b's side; one may be missing. */
  ab?: Peering
  ba?: Peering
  issues: Issue[]
}

export interface Topology {
  nodes: TopoNode[]
  edges: TopoEdge[]
  width: number
  height: number
}

const COL = 230
const ROW = 150
/** Half a node box (196 wide) plus room, so the outer boxes are not cut off. */
const MARGIN = 120

/** vWAN connects a spoke by peering it to the hub's managed VNet, named hv_<hub>_<guid>. */
const hubOfManaged = (vnetId: string) => /\/virtualnetworks\/hv_(.+)_[0-9a-f-]{36}$/.exec(vnetId)?.[1]

function peeringIssues(
  e: Estate,
  a: string,
  b: string,
  ab: Peering | undefined,
  ba: Peering | undefined,
  forwarders: Map<string, string[]>,
  imported: (id: string) => boolean,
): Issue[] {
  const issues: Issue[] = []
  const name = (p: Peering) => `${p.name} on ${p.vnet}`
  for (const p of [ab, ba]) {
    if (!p) continue
    if (p.state && p.state !== 'Connected') issues.push({ severity: 'error', text: `${name(p)} is ${p.state}` })
    else if (p.syncLevel && p.syncLevel !== 'FullyInSync') issues.push({ severity: 'warning', text: `${name(p)} is ${p.syncLevel}` })
  }
  const one = ab ?? ba
  if (one && !(ab && ba) && imported(ab ? b : a)) issues.push({ severity: 'error', text: `Only one side: ${name(one)} has no peering back` })
  for (const [p, back, remote] of [
    [ab, ba, b],
    [ba, ab, a],
  ] as const) {
    if (!p) continue
    if (p.useRemoteGateways && back && !back.allowGatewayTransit)
      issues.push({ severity: 'error', text: `${p.vnet} uses remote gateways, but ${back.vnet} doesn't allow gateway transit` })
    if (p.useRemoteGateways && e.imported.has('hybrid') && imported(remote) && !e.gateways.some((g) => g.vnetId === remote))
      issues.push({ severity: 'error', text: `${p.vnet} uses remote gateways, but the other side has no gateway` })
    const fwd = forwarders.get(remote)
    if (!p.allowForwardedTraffic && fwd?.length)
      issues.push({ severity: 'warning', text: `${name(p)} refuses forwarded traffic, but the other side forwards (${fwd.join(', ')})` })
  }
  return issues
}

export function buildTopology(e: Estate): Topology {
  const nodes = new Map<string, Omit<TopoNode, 'x' | 'y'>>()
  const forwarders = new Map<string, string[]>()
  const vnetOfSubnet = (id: string) => id.split('/subnets/')[0]!
  for (const n of e.nics.filter((x) => x.ipForwarding && x.subnetId)) {
    const list = forwarders.get(vnetOfSubnet(n.subnetId)) ?? []
    if (!list.includes(n.nic)) list.push(n.nic)
    forwarders.set(vnetOfSubnet(n.subnetId), list)
  }
  for (const f of e.firewalls.filter((x) => x.subnetId)) {
    const list = forwarders.get(vnetOfSubnet(f.subnetId)) ?? []
    if (!list.includes(f.name)) list.push(f.name)
    forwarders.set(vnetOfSubnet(f.subnetId), list)
  }

  for (const v of e.vnets)
    nodes.set(v.id, {
      id: v.id,
      kind: 'vnet',
      name: v.name,
      spaces: v.spaces.map(formatCidr),
      gateway: e.gateways.some((g) => g.vnetId === v.id),
      forwarders: forwarders.get(v.id) ?? [],
      vnet: v,
    })
  for (const h of e.hubs) nodes.set(h.id, { id: h.id, kind: 'vwan-hub', name: h.name, spaces: h.prefixes.map(formatCidr), gateway: true, forwarders: [] })

  // Where a peering points: an imported VNet, a vWAN hub (through its managed VNet), or a VNet outside the imports.
  const target = (vnetId: string, remoteSpaces: string[]) => {
    if (nodes.has(vnetId)) return vnetId
    const hub = hubOfManaged(vnetId)
    const vwan = hub && e.hubs.find((h) => h.name.toLowerCase() === hub)
    if (vwan) return vwan.id
    if (!nodes.has(vnetId))
      nodes.set(vnetId, {
        id: vnetId,
        kind: hub ? 'vwan-hub' : 'external',
        name: hub ? `${hub} (vWAN hub)` : vnetId.split('/').pop()!,
        spaces: remoteSpaces,
        gateway: false,
        forwarders: [],
      })
    return vnetId
  }

  const pairs = new Map<string, { a: string; b: string; ab?: Peering; ba?: Peering }>()
  for (const p of e.peerings) {
    const from = p.vnetId
    if (!nodes.has(from)) continue
    const to = target(p.remoteVnetId, p.remoteSpaces.map(formatCidr))
    const [a, b] = from < to ? [from, to] : [to, from]
    const key = `${a}|${b}`
    const pair = pairs.get(key) ?? { a, b }
    if (from === a) pair.ab = p
    else pair.ba = p
    pairs.set(key, pair)
  }
  const imported = (id: string) => nodes.get(id)?.kind === 'vnet'
  const edges: TopoEdge[] = [...pairs.entries()].map(([id, p]) => ({
    id,
    a: p.a,
    b: p.b,
    kind: 'peering',
    ab: p.ab,
    ba: p.ba,
    issues: peeringIssues(e, p.a, p.b, p.ab, p.ba, forwarders, imported),
  }))

  // On-prem: local network gateways through their connections, VPN sites to the hubs of their WAN.
  for (const c of e.connections) {
    const gw = e.gateways.find((g) => g.id === c.gatewayId)
    const site = e.sites.find((s) => s.id === c.localGatewayId)
    if (!gw || !site || !nodes.has(gw.vnetId)) continue
    if (!nodes.has(site.id))
      nodes.set(site.id, { id: site.id, kind: 'site', name: site.name, spaces: site.prefixes.map(formatCidr), gateway: false, forwarders: [] })
    edges.push({ id: `${gw.vnetId}|${site.id}`, a: gw.vnetId, b: site.id, kind: 'vpn', issues: [] })
  }
  for (const site of e.sites.filter((s) => s.kind === 'VPN site')) {
    const hub = e.hubs[0] && e.hubs.length === 1 ? e.hubs[0] : undefined
    if (!hub) continue
    nodes.set(site.id, { id: site.id, kind: 'site', name: site.name, spaces: site.prefixes.map(formatCidr), gateway: false, forwarders: [] })
    edges.push({ id: `${hub.id}|${site.id}`, a: hub.id, b: site.id, kind: 'vpn', issues: [] })
  }

  return layout([...nodes.values()], edges)
}

/**
 * Hub and spoke: each group of connected networks gets a column block, its
 * best-connected network in the middle row, sites above it and the rest
 * below in a row. Networks with no peering go in a row of their own.
 */
function layout(raw: Omit<TopoNode, 'x' | 'y'>[], edges: TopoEdge[]): Topology {
  const peers = new Map<string, Set<string>>(raw.map((n) => [n.id, new Set()]))
  for (const ed of edges) {
    peers.get(ed.a)?.add(ed.b)
    peers.get(ed.b)?.add(ed.a)
  }
  const kind = new Map(raw.map((n) => [n.id, n.kind]))
  const placed = new Map<string, { x: number; y: number }>()
  const seen = new Set<string>()
  let col = 0

  // Bigger groups first, in a stable order.
  const groups: string[][] = []
  for (const n of raw) {
    if (seen.has(n.id) || !peers.get(n.id)!.size) continue
    const group: string[] = []
    const queue = [n.id]
    seen.add(n.id)
    while (queue.length) {
      const id = queue.shift()!
      group.push(id)
      for (const p of peers.get(id)!) {
        if (seen.has(p)) continue
        seen.add(p)
        queue.push(p)
      }
    }
    groups.push(group)
  }
  groups.sort((a, b) => b.length - a.length)

  for (const group of groups) {
    const centre = [...group]
      .filter((id) => kind.get(id) !== 'site')
      .sort((a, b) => peers.get(b)!.size - peers.get(a)!.size || Number(kind.get(b) === 'vwan-hub') - Number(kind.get(a) === 'vwan-hub'))[0]!
    const sites = group.filter((id) => kind.get(id) === 'site')
    const others = group.filter((id) => id !== centre && kind.get(id) !== 'site')
    // Spokes of spokes go after their parent, so the row reads left to right by branch.
    const ordered = [...others.filter((id) => peers.get(centre)!.has(id)), ...others.filter((id) => !peers.get(centre)!.has(id))]
    const width = Math.max(ordered.length, sites.length, 1)
    const mid = col + (width - 1) / 2
    placed.set(centre, { x: mid, y: 1 })
    sites.forEach((id, i) => placed.set(id, { x: mid - (sites.length - 1) / 2 + i, y: 0 }))
    ordered.forEach((id, i) => placed.set(id, { x: mid - (ordered.length - 1) / 2 + i, y: 2 }))
    col += width + 0.5
  }
  const loose = raw.filter((n) => !placed.has(n.id))
  loose.forEach((n, i) => placed.set(n.id, { x: i, y: 3.3 }))
  const hasLoose = loose.length > 0

  const maxX = Math.max(1, col - 1.5, loose.length - 1)
  const nodes = raw.map((n) => {
    const p = placed.get(n.id)!
    return { ...n, x: MARGIN + p.x * COL, y: MARGIN + p.y * ROW }
  })
  return { nodes, edges, width: MARGIN * 2 + maxX * COL, height: MARGIN * 2 + (hasLoose ? 3.3 : 2) * ROW }
}
