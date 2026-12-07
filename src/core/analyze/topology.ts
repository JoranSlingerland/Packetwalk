/**
 * Topology: the imported VNets with their peerings, vWAN hubs and on-prem
 * sites, laid out for a diagram that stays readable from one hub with a few
 * spokes to many hubs with thousands.
 *
 * Every hub gets a block: its on-prem sites in a row above it, its spokes in
 * a wrapped grid below, wired to it with right-angled lines that share a
 * trunk and a bus per row. Blocks sit side by side in bands that wrap for a
 * screen-like shape; hubs in a band are linked through a channel just above
 * them (hub peerings, and the hubs of a Standard Virtual WAN). Links that don't fit that tree (a spoke peered to a second hub, a
 * spoke of a spoke) are straight "cross" lines. VNets with no links at all
 * go in a grid at the bottom. Each peering pair carries the problems in its
 * flags, read from both sides.
 *
 * Healthy spokes merge: per hub and subscription, the spokes whose only link
 * is a healthy one to their hub become one box. That keeps thousands of spokes
 * down to the few boxes worth looking at: the groups, and every spoke with a
 * problem or a link of its own. Merged spokes stay in the result, marked with
 * their group, so they can still be found; an expanded hub shows every spoke.
 */
import type { Estate, Peering, Vnet } from '../checks/estate'
import { formatCidr, summarize, tryParseCidr, type Cidr } from '../ip'

export type NodeKind = 'vnet' | 'external' | 'vwan-hub' | 'site' | 'merged'
export type Role = 'hub' | 'spoke' | 'site' | 'loose'
export type EdgeKind = 'peering' | 'vwan' | 'vpn' | 'wan'
export type Severity = 'error' | 'warning'

export interface TopoNode {
  id: string
  kind: NodeKind
  role: Role
  name: string
  /** Address spaces, prefixes or the hub's range, as text. */
  spaces: string[]
  /** A VPN or ExpressRoute gateway in it (always for a vWAN hub). */
  gateway: boolean
  /** The NVAs (NICs with IP forwarding) and firewalls in it. */
  forwarders: string[]
  /** For a vWAN hub: its Virtual WAN's name. */
  wan?: string
  vnet?: Vnet
  /** The hub it is drawn with; a hub's is its own ID, a loose node's empty. */
  group: string
  /** How many of its links have problems, and the worst of them. */
  problems: number
  status?: Severity
  /** For merged spokes: the IDs of the spokes it stands for, and their subscription. */
  members?: string[]
  subscription?: string
  /** For merged spokes: the smallest prefix covering all their address space ("spaces" is the exact summary). */
  cover?: string
  /** For a spoke drawn as part of a merged box: that box's ID. It shares the box's place. */
  mergedInto?: string
  /** Top-left corner and size. */
  x: number
  y: number
  w: number
  h: number
}

export interface Issue {
  severity: Severity
  text: string
}

export interface TopoEdge {
  id: string
  a: string
  b: string
  kind: EdgeKind
  /** The peering on a's side and on b's side; one may be missing. */
  ab?: Peering
  ba?: Peering
  issues: Issue[]
  /** The SVG path the line follows. */
  path: string
  /** Outside the hub-and-spoke tree: worth hiding when there are many. */
  cross: boolean
  /** A link of a merged spoke: not drawn, as its box's line stands for it. */
  hidden?: boolean
  /** For a merged box's line: how many links it stands for. */
  merged?: number
}

export interface TopologyOptions {
  /** Merge healthy spokes into one box per hub and subscription (on unless turned off). */
  merge?: boolean
  /** Hubs that show every spoke. */
  expanded?: ReadonlySet<string>
}

export interface Topology {
  nodes: TopoNode[]
  edges: TopoEdge[]
  width: number
  height: number
}

export const HUB = { w: 224, h: 76 }
export const TILE = { w: 176, h: 50 }
const GAP_X = 18
const ROW_GAP = 40
const HUB_TO_GRID = 60
const SITE_GAP = 110
const BLOCK_GAP = 140
const BAND_GAP = 150
/** Bands only wrap past this width, so a small estate stays on one row. */
const MIN_BAND = 2400
/** The width-to-height ratio bands aim for: a wide screen, less the panel beside the drawing. */
const ASPECT = 2.2
const MARGIN = 48
/** Beyond this many hub-to-hub lines, they're drawn like cross lines. */
const MAX_HUB_LINES = 60
/** Hubs with fewer spokes than this keep them all; a merged box holds at least MERGE_MIN. */
export const MERGE_FROM = 12
const MERGE_MIN = 3

/** The smallest prefix holding all the given ones (of the first's IP version). */
function covering(cidrs: Cidr[]): Cidr | undefined {
  const same = cidrs.filter((c) => c.version === cidrs[0]?.version)
  if (!same.length) return undefined
  const bits = same[0]!.version === 4 ? 32 : 128
  let low = same[0]!.network
  let high = 0n
  for (const c of same) {
    const last = c.network | ((1n << BigInt(bits - c.prefix)) - 1n)
    if (c.network < low) low = c.network
    if (last > high) high = last
  }
  const diff = low ^ high
  const prefix = bits - (diff ? diff.toString(2).length : 0)
  const mask = prefix ? ((1n << BigInt(bits)) - 1n) ^ ((1n << BigInt(bits - prefix)) - 1n) : 0n
  return { version: same[0]!.version, network: low & mask, prefix }
}

const subscriptionOf = (id: string) => /\/subscriptions\/([^/]+)\//i.exec(id)?.[1]?.toLowerCase() ?? ''

/** vWAN connects a spoke by peering it to the hub's managed VNet, named hv_<hub>_<guid>. */
const hubOfManaged = (vnetId: string) => /\/virtualnetworks\/hv_(.+)_[0-9a-f-]{36}$/.exec(vnetId)?.[1]
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })

type Draft = Omit<TopoNode, 'role' | 'group' | 'problems' | 'status' | 'mergedInto' | 'x' | 'y' | 'w' | 'h'>
type DraftEdge = Omit<TopoEdge, 'path' | 'cross'>

function peeringIssues(
  e: Estate,
  a: string,
  b: string,
  ab: Peering | undefined,
  ba: Peering | undefined,
  forwarders: Map<string, string[]>,
  gateways: Set<string>,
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
    if (p.useRemoteGateways && e.imported.has('hybrid') && imported(remote) && !gateways.has(remote))
      issues.push({ severity: 'error', text: `${p.vnet} uses remote gateways, but the other side has no gateway` })
    const fwd = forwarders.get(remote)
    if (!p.allowForwardedTraffic && fwd?.length)
      issues.push({ severity: 'warning', text: `${name(p)} refuses forwarded traffic, but the other side forwards (${fwd.join(', ')})` })
  }
  return issues
}

export function buildTopology(e: Estate, options: TopologyOptions = {}): Topology {
  const nodes = new Map<string, Draft>()
  const forwarders = new Map<string, string[]>()
  const addForwarder = (vnetId: string, name: string) => {
    const list = forwarders.get(vnetId) ?? []
    if (!list.includes(name)) list.push(name)
    forwarders.set(vnetId, list)
  }
  const vnetOfSubnet = (id: string) => id.split('/subnets/')[0]!
  for (const n of e.nics) if (n.ipForwarding && n.subnetId) addForwarder(vnetOfSubnet(n.subnetId), n.nic)
  for (const f of e.firewalls) if (f.subnetId) addForwarder(vnetOfSubnet(f.subnetId), f.name)
  const gateways = new Set(e.gateways.map((g) => g.vnetId))

  for (const v of e.vnets)
    nodes.set(v.id, {
      id: v.id,
      kind: 'vnet',
      name: v.name,
      spaces: v.spaces.map(formatCidr),
      gateway: gateways.has(v.id),
      forwarders: forwarders.get(v.id) ?? [],
      vnet: v,
    })
  const hubByName = new Map<string, string>()
  for (const h of e.hubs) {
    hubByName.set(h.name.toLowerCase(), h.id)
    const firewall = h.firewallId ? [h.firewallId.split('/').pop()!] : []
    nodes.set(h.id, { id: h.id, kind: 'vwan-hub', name: h.name, spaces: h.prefixes.map(formatCidr), gateway: true, forwarders: firewall, wan: h.wan })
  }

  // Where a peering points: an imported VNet, a vWAN hub (through its managed VNet), or a VNet outside the imports.
  const target = (vnetId: string, remoteSpaces: string[]) => {
    if (nodes.has(vnetId)) return vnetId
    const hub = hubOfManaged(vnetId)
    const vwan = hub && hubByName.get(hub)
    if (vwan) return vwan
    nodes.set(vnetId, {
      id: vnetId,
      kind: hub ? 'vwan-hub' : 'external',
      name: hub ? `${hub} (vWAN hub)` : vnetId.split('/').pop()!,
      spaces: remoteSpaces,
      gateway: !!hub,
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
  const edges: DraftEdge[] = [...pairs.entries()].map(([id, p]) => ({
    id,
    a: p.a,
    b: p.b,
    kind: nodes.get(p.a)!.kind === 'vwan-hub' || nodes.get(p.b)!.kind === 'vwan-hub' ? 'vwan' : 'peering',
    ab: p.ab,
    ba: p.ba,
    issues: peeringIssues(e, p.a, p.b, p.ab, p.ba, forwarders, gateways, imported),
  }))

  // On-prem: local network gateways through their connections, VPN sites through the hub gateways' connections.
  for (const s of e.sites)
    nodes.set(s.id.toLowerCase(), { id: s.id.toLowerCase(), kind: 'site', name: s.name, spaces: s.prefixes.map(formatCidr), gateway: false, forwarders: [] })
  const gatewayVnet = new Map(e.gateways.map((g) => [g.id.toLowerCase(), g.vnetId]))
  const vpn = new Set<string>()
  const addVpn = (net: string | undefined, site: string) => {
    const key = `${net}|${site}`
    if (!net || !nodes.has(net) || !nodes.has(site) || vpn.has(key)) return
    vpn.add(key)
    edges.push({ id: key, a: net, b: site, kind: 'vpn', issues: [] })
  }
  for (const c of e.connections) addVpn(gatewayVnet.get(c.gatewayId.toLowerCase()), c.localGatewayId.toLowerCase())
  const hubIds = new Map(e.hubs.map((h) => [h.id.toLowerCase(), h.id]))
  for (const l of e.vwanSiteLinks) addVpn(hubIds.get(l.hubId), l.siteId)

  return layout(e, [...nodes.values()], edges, options)
}

function layout(e: Estate, drafts: Draft[], drafted: DraftEdge[], options: TopologyOptions): Topology {
  const peers = new Map<string, Set<string>>(drafts.map((n) => [n.id, new Set()]))
  for (const ed of drafted) {
    peers.get(ed.a)!.add(ed.b)
    peers.get(ed.b)!.add(ed.a)
  }
  const draft = new Map(drafts.map((n) => [n.id, n]))
  const degree = (id: string) => peers.get(id)!.size
  const isHub = (n: Draft) =>
    n.kind === 'vwan-hub' || (n.kind !== 'site' && (degree(n.id) >= 3 || (degree(n.id) >= 2 && (n.gateway || n.forwarders.length > 0))))

  // Connected groups, largest first; a group with no hub-like network gets its best-connected one.
  const component = new Map<string, number>()
  const components: string[][] = []
  for (const n of drafts) {
    if (component.has(n.id) || !degree(n.id)) continue
    const members = [n.id]
    component.set(n.id, components.length)
    for (let i = 0; i < members.length; i++)
      for (const p of peers.get(members[i]!)!)
        if (!component.has(p)) {
          component.set(p, components.length)
          members.push(p)
        }
    components.push(members)
  }
  const order = components.map((_, i) => i).sort((a, b) => components[b]!.length - components[a]!.length)
  const rank = new Map(order.map((c, i) => [c, i]))
  const hubs = new Set<string>()
  for (const members of components) {
    const found = members.filter((id) => isHub(draft.get(id)!))
    if (found.length) found.forEach((id) => hubs.add(id))
    else {
      const candidates = members.filter((id) => draft.get(id)!.kind !== 'site')
      hubs.add((candidates.length ? candidates : members).reduce((best, id) => (degree(id) > degree(best) ? id : best)))
    }
  }

  // Hubs in order: by group, VNet hubs before the hubs of each Virtual WAN, then by name.
  const hubList = [...hubs]
    .map((id) => draft.get(id)!)
    .sort((a, b) => rank.get(component.get(a.id)!)! - rank.get(component.get(b.id)!)! || (a.wan ?? '').localeCompare(b.wan ?? '') || byName(a, b))

  // Every other linked node joins the nearest hub; ties go to the hub listed first.
  const group = new Map<string, string>(hubList.map((h) => [h.id, h.id]))
  let frontier = hubList.map((h) => h.id)
  while (frontier.length) {
    const next: string[] = []
    for (const id of frontier)
      for (const p of peers.get(id)!)
        if (!group.has(p)) {
          group.set(p, group.get(id)!)
          next.push(p)
        }
    frontier = next
  }

  // Standard Virtual WANs link their hubs to each other: one line between each neighbouring pair.
  const wanType = new Map(e.hubs.map((h) => [h.id, h.wanType.toLowerCase()]))
  const wanEdges: DraftEdge[] = []
  for (let i = 1; i < hubList.length; i++) {
    const [a, b] = [hubList[i - 1]!, hubList[i]!]
    if (a.wan && a.wan === b.wan && wanType.get(a.id) === 'standard' && wanType.get(b.id) === 'standard')
      wanEdges.push({ id: `wan|${a.id}|${b.id}`, a: a.id, b: b.id, kind: 'wan', issues: [] })
  }

  // Members per hub, in one pass rather than one scan per hub.
  const members = new Map<string, Draft[]>(hubList.map((h) => [h.id, []]))
  for (const n of drafts) {
    const g = group.get(n.id)
    if (g && g !== n.id) members.get(g)!.push(n)
  }

  // Healthy spokes merge, per hub and subscription: those whose only link is a healthy one to their hub.
  const troubled = new Set(drafted.filter((ed) => ed.issues.length).flatMap((ed) => [ed.a, ed.b]))
  const mergedInto = new Map<string, string>()
  const groups: Draft[] = []
  const groupLinks: DraftEdge[] = []
  if (options.merge !== false)
    for (const hub of hubList) {
      const mine = members.get(hub.id)!
      if (options.expanded?.has(hub.id) || mine.filter((n) => n.kind !== 'site').length < MERGE_FROM) continue
      const bySub = new Map<string, Draft[]>()
      for (const n of mine) {
        if ((n.kind !== 'vnet' && n.kind !== 'external') || degree(n.id) !== 1 || troubled.has(n.id)) continue
        const list = bySub.get(subscriptionOf(n.id)) ?? []
        list.push(n)
        bySub.set(subscriptionOf(n.id), list)
      }
      const made: Draft[] = []
      for (const [subscription, list] of bySub) {
        if (list.length < MERGE_MIN) continue
        const id = `merged|${hub.id}|${subscription}`
        const cidrs = list.flatMap((n) => n.vnet?.spaces ?? n.spaces.map((t) => tryParseCidr(t)).filter((c): c is Cidr => !!c))
        const cover = covering(cidrs)
        made.push({
          id,
          kind: 'merged',
          name: `${list.length} spokes`,
          spaces: summarize(cidrs).map(formatCidr),
          ...(cover && { cover: formatCidr(cover) }),
          gateway: false,
          forwarders: [],
          members: list.map((n) => n.id),
          subscription,
        })
        for (const n of list) mergedInto.set(n.id, id)
        group.set(id, hub.id)
        groupLinks.push({ id: `${hub.id}|${id}`, a: hub.id, b: id, kind: hub.kind === 'vwan-hub' ? 'vwan' : 'peering', issues: [] })
      }
      groups.push(...made)
      members.set(hub.id, [...made, ...mine.filter((n) => !mergedInto.has(n.id))])
    }

  const span = (n: number) => (n ? n * TILE.w + (n - 1) * GAP_X : 0)
  const stack = (rows: number) => (rows ? rows * TILE.h + (rows - 1) * ROW_GAP : 0)
  const rowsOf = (n: number, c: number) => (n ? Math.ceil(n / c) : 0)
  const blocks = hubList.map((hub) => {
    const mine = members.get(hub.id)!
    const sites = mine.filter((n) => n.kind === 'site').sort(byName)
    // Merged boxes first, then the spokes shown on their own.
    const spokes = mine.filter((n) => n.kind !== 'site').sort((a, b) => Number(b.kind === 'merged') - Number(a.kind === 'merged') || byName(a, b))
    const cols = spokes.length <= 8 ? Math.max(1, spokes.length) : Math.min(14, Math.max(8, Math.ceil(Math.sqrt(spokes.length * 1.6))))
    const siteCols = Math.max(1, Math.min(sites.length, Math.max(cols, 4)))
    const width = Math.max(HUB.w, span(Math.min(cols, spokes.length)), span(Math.min(siteCols, sites.length))) + 2 * 24
    const siteRows = rowsOf(sites.length, siteCols)
    const spokeRows = rowsOf(spokes.length, cols)
    const height = stack(siteRows) + SITE_GAP + HUB.h + (spokeRows ? HUB_TO_GRID + stack(spokeRows) : 0)
    return { hub, sites, spokes, cols, siteCols, width, height, siteRows }
  })

  // Blocks go in bands, wrapping once a band is about as wide as the whole drawing should be
  // for a screen-like shape; each band has its own hub row, below its tallest stack of sites.
  const area = blocks.reduce((sum, b) => sum + (b.width + BLOCK_GAP) * b.height, 0)
  const target = Math.max(MIN_BAND, ...blocks.map((b) => b.width), Math.sqrt(area * ASPECT))
  const bands: (typeof blocks)[] = []
  let bandWidth = Infinity
  for (const b of blocks) {
    if (bandWidth + b.width > target) {
      bands.push([])
      bandWidth = 0
    }
    bands.at(-1)!.push(b)
    bandWidth += b.width + BLOCK_GAP
  }

  const placed = new Map<string, { x: number; y: number; w: number; h: number; role: Role }>()
  const anchor = new Map<string, string>()
  const hubRow = new Map<string, { y: number; band: number }>()
  let bottom = MARGIN
  let right = MARGIN
  for (const [bandNo, band] of bands.entries()) {
    const maxSiteRows = Math.max(0, ...band.map((b) => b.siteRows))
    const hubY = (bandNo ? bottom + BAND_GAP : MARGIN) + stack(maxSiteRows) + (maxSiteRows ? SITE_GAP : 70)
    let x0 = MARGIN
    bottom = hubY + HUB.h
    for (const b of band) {
      layBlock(b, x0, hubY)
      hubRow.set(b.hub.id, { y: hubY, band: bandNo })
      x0 += b.width + BLOCK_GAP
    }
    right = Math.max(right, x0 - BLOCK_GAP)
  }

  function layBlock(b: (typeof blocks)[number], x0: number, hubY: number) {
    const cx = x0 + b.width / 2
    placed.set(b.hub.id, { x: cx - HUB.w / 2, y: hubY, ...HUB, role: 'hub' })
    const hubBottom = hubY + HUB.h

    // Spokes: a grid below the hub, a bus above each row, a trunk down the left.
    const left = cx - span(Math.min(b.cols, b.spokes.length)) / 2
    const trunk = left - 14
    const top0 = hubBottom + HUB_TO_GRID
    const bus0 = top0 - ROW_GAP / 2
    b.spokes.forEach((n, i) => {
      const r = Math.floor(i / b.cols)
      const x = left + (i % b.cols) * (TILE.w + GAP_X)
      const y = top0 + r * (TILE.h + ROW_GAP)
      const tx = x + TILE.w / 2
      placed.set(n.id, { x, y, ...TILE, role: 'spoke' })
      anchor.set(n.id, r === 0 ? `M${cx},${hubBottom}V${bus0}H${tx}V${y}` : `M${cx},${hubBottom}V${bus0}H${trunk}V${y - ROW_GAP / 2}H${tx}V${y}`)
      bottom = Math.max(bottom, y + TILE.h)
    })

    // Sites: rows above the hub, the lowest nearest; a bus under each row, a trunk down the right.
    const sitesW = span(Math.min(b.siteCols, b.sites.length))
    const sLeft = cx - sitesW / 2
    const sTrunk = sLeft + sitesW + 14
    const lowest = hubY - SITE_GAP
    const sBus0 = lowest + 30
    b.sites.forEach((n, i) => {
      const r = Math.floor(i / b.siteCols)
      const x = sLeft + (i % b.siteCols) * (TILE.w + GAP_X)
      const y = lowest - TILE.h - r * (TILE.h + ROW_GAP)
      const sx = x + TILE.w / 2
      const sb = y + TILE.h
      placed.set(n.id, { x, y, ...TILE, role: 'site' })
      anchor.set(n.id, r === 0 ? `M${cx},${hubY}V${sBus0}H${sx}V${sb}` : `M${cx},${hubY}V${sBus0}H${sTrunk}V${sb + ROW_GAP / 2}H${sx}V${sb}`)
    })
  }

  // Networks with no links: a grid of their own at the bottom.
  const loose = drafts.filter((n) => !group.has(n.id)).sort(byName)
  const looseCols = Math.min(16, Math.max(1, Math.ceil(Math.sqrt(loose.length * 2.5))))
  const looseTop = bottom + 110
  loose.forEach((n, i) => {
    placed.set(n.id, {
      x: MARGIN + (i % looseCols) * (TILE.w + GAP_X),
      y: looseTop + Math.floor(i / looseCols) * (TILE.h + ROW_GAP / 2),
      ...TILE,
      role: 'loose',
    })
  })
  if (loose.length) {
    const rows = Math.ceil(loose.length / looseCols)
    bottom = looseTop + rows * TILE.h + (rows - 1) * (ROW_GAP / 2)
  }

  // A merged spoke shares its box's place, so selecting or finding it points at the box.
  for (const [id, box] of mergedInto) placed.set(id, placed.get(box)!)

  // Paths: tree links follow the bus, hub-to-hub links the channel above the hubs, the rest a straight line.
  const centre = (id: string) => {
    const p = placed.get(id)!
    return [p.x + p.w / 2, p.y + p.h / 2] as const
  }
  const all = [...drafted, ...wanEdges, ...groupLinks]
  const hubLinks = all.filter((ed) => hubs.has(ed.a) && hubs.has(ed.b))
  const lane = new Map(hubLinks.map((ed, i) => [ed.id, i]))
  const crowded = hubLinks.length > MAX_HUB_LINES
  const treePath = (hub: string, other: string) => (hubs.has(hub) && !hubs.has(other) && group.get(other) === hub ? anchor.get(other) : undefined)
  const groupLink = new Map(groupLinks.map((ed) => [ed.id, groups.find((g) => g.id === ed.b)!.members!.length]))
  const edges: TopoEdge[] = all.map((ed) => {
    if (mergedInto.has(ed.a) || mergedInto.has(ed.b)) return { ...ed, path: '', cross: false, hidden: true }
    if (groupLink.has(ed.id)) return { ...ed, path: anchor.get(ed.b)!, cross: false, merged: groupLink.get(ed.id) }
    const via = treePath(ed.a, ed.b) ?? treePath(ed.b, ed.a)
    if (via) return { ...ed, path: via, cross: false }
    const [ra, rb] = [hubRow.get(ed.a), hubRow.get(ed.b)]
    if (lane.has(ed.id) && !crowded && ra && rb) {
      const l = lane.get(ed.id)! % 6
      const [ax] = centre(ed.a)
      const [bx] = centre(ed.b)
      const ya = ra.y - 16 - l * 8
      // In one band: through the channel above the hubs. Across bands: up into the
      // own band's channel, over to the gutter on the left, and into the other band's.
      if (ra.band === rb.band) return { ...ed, path: `M${ax},${ra.y}V${ya}H${bx}V${rb.y}`, cross: false }
      const yb = rb.y - 16 - l * 8
      const gutter = 12 + l * 5
      return { ...ed, path: `M${ax},${ra.y}V${ya}H${gutter}V${yb}H${bx}V${rb.y}`, cross: false }
    }
    const [ax, ay] = centre(ed.a)
    const [bx, by] = centre(ed.b)
    return { ...ed, path: `M${ax},${ay}L${bx},${by}`, cross: true }
  })

  const problemCount = new Map<string, { n: number; worst?: Severity }>()
  for (const ed of edges) {
    if (!ed.issues.length) continue
    const worst: Severity = ed.issues.some((i) => i.severity === 'error') ? 'error' : 'warning'
    for (const end of [ed.a, ed.b]) {
      const c = problemCount.get(end) ?? { n: 0 }
      c.n++
      if (worst === 'error' || !c.worst) c.worst = worst
      problemCount.set(end, c)
    }
  }

  const nodes: TopoNode[] = [...drafts, ...groups].map((n) => {
    const p = placed.get(n.id)!
    const c = problemCount.get(n.id)
    const box = mergedInto.get(n.id)
    return {
      ...n,
      role: p.role,
      group: group.get(n.id) ?? '',
      problems: c?.n ?? 0,
      status: c?.worst,
      ...(box && { mergedInto: box }),
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
    }
  })
  const width = Math.max(right, MARGIN + (loose.length ? span(Math.min(looseCols, loose.length)) : 0)) + MARGIN
  return { nodes, edges, width, height: bottom + MARGIN }
}
