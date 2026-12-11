/**
 * NSG flow check: which NSG rule decides a flow between two addresses, read
 * from the imported estate. Azure checks the NSGs on the way out of the
 * source (its NIC's, then its subnet's) and on the way in at the destination
 * (its subnet's, then its NIC's); each NSG's rules go by priority and the
 * first that matches decides. Traffic passes only if every NSG on the way
 * allows it. Routing and firewalls in between are not looked at.
 */
import type { Estate, Nsg, NsgRule, Subnet, Vnet } from '../checks/estate'
import { containsIp, tryParseCidr, tryParseIp, type Cidr, type IpAddress } from '../ip'

export type Protocol = 'Tcp' | 'Udp' | 'Icmp' | 'Any'

export interface Flow {
  source: string
  destination: string
  protocol: Protocol
  /** Destination port; ignored for ICMP. */
  port: number
  /** Source port; usually unknown, so rules that limit it count as matching only "*". */
  sourcePort?: number
}

/** The service tag list, when loaded: a tag's prefixes, or undefined for a tag it doesn't know. */
export type TagResolver = (tag: string) => Cidr[] | undefined

/** Where an address sits in the estate. */
export interface Endpoint {
  ip: IpAddress
  text: string
  vnet?: Vnet
  subnet?: Subnet
  nic?: { name: string; nsgId: string }
}

export type Outcome = 'match' | 'no' | 'unknown'

export interface RuleCheck {
  rule: NsgRule
  outcome: Outcome
  /** Why it doesn't match, or what couldn't be told. */
  reason?: string
}

export interface NsgPass {
  nsg: Nsg
  /** Where it is attached on this flow's way. */
  at: string
  direction: 'Outbound' | 'Inbound'
  /** Rules in the order Azure checks them, up to and including the one that decided. */
  checked: RuleCheck[]
  decided?: NsgRule
  /** No decision: a rule before any match depends on something the imports don't tell. */
  undetermined?: string
}

export type Verdict =
  | { kind: 'allowed'; passes: NsgPass[] }
  | { kind: 'denied'; by: NsgPass; passes: NsgPass[] }
  | { kind: 'unknown'; why: string; passes: NsgPass[] }
  | { kind: 'error'; message: string }

export interface Evaluation {
  source?: Endpoint
  destination?: Endpoint
  verdict: Verdict
  /** Notes on what was and wasn't evaluated. */
  notes: string[]
}

const AZURE_PLATFORM = ['168.63.129.16/32'].map((c) => tryParseCidr(c)!)
const PRIVATE = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', 'fc00::/7', 'fe80::/10'].map((c) => tryParseCidr(c)!)

function locate(e: Estate, text: string): Endpoint | undefined {
  const ip = tryParseIp(text.trim())
  if (!ip) return undefined
  const nic = e.nics.find((n) => n.ip === text.trim())
  const subnets = e.vnets.flatMap((vnet) => vnet.subnets.map((subnet) => ({ vnet, subnet })))
  const home = nic ? subnets.find((x) => x.subnet.id === nic.subnetId) : subnets.find((x) => x.subnet.prefixes.some((p) => containsIp(p, ip)))
  const vnet = home?.vnet ?? e.vnets.find((v) => v.spaces.some((s) => containsIp(s, ip)))
  return { ip, text: text.trim(), vnet, subnet: home?.subnet, nic: nic ? { name: nic.nic, nsgId: nic.nsgId } : undefined }
}

/**
 * What VirtualNetwork means for an NSG in this VNet: its own space, the peered VNets' spaces,
 * through a gateway the on-prem ranges, and the prefixes of its user-defined routes.
 */
interface VnetSpace {
  /** What the VirtualNetwork tag matches. */
  tag: Cidr[]
  /** The same without route prefixes: what the Internet tag leaves out. */
  networks: Cidr[]
}

function virtualNetwork(e: Estate, vnet: Vnet | undefined): VnetSpace {
  if (!vnet) return { tag: [], networks: [] }
  const peerings = e.peerings.filter((p) => p.vnetId === vnet.id && (!p.state || p.state === 'Connected'))
  const gatewayVnets = new Set([vnet.id, ...peerings.filter((p) => p.useRemoteGateways).map((p) => p.remoteVnetId)])
  const hasGateway = e.gateways.some((g) => gatewayVnets.has(g.vnetId))
  const onPrem = hasGateway ? e.sites.filter((s) => s.kind === 'local network gateway').flatMap((s) => s.prefixes) : []
  // Azure adds the prefixes of user-defined routes in the VNet too: a 0.0.0.0/0 route makes the tag match everything.
  const tables = new Set(vnet.subnets.map((s) => s.routeTableId).filter(Boolean))
  const udrs = e.routeTables.filter((t) => tables.has(t.id)).flatMap((t) => t.routes.map((r) => r.prefix))
  const networks = [...vnet.spaces, ...peerings.flatMap((p) => p.remoteSpaces), ...onPrem]
  return { tag: [...networks, ...udrs], networks }
}

type AddressMatch = { outcome: Outcome; reason?: string }

/** Whether an address falls in a rule's source or destination list. */
function addressIn(list: string[], ep: Endpoint, vnetSpace: VnetSpace, tags: TagResolver | undefined): AddressMatch {
  const unknown: string[] = []
  for (const raw of list) {
    const a = raw.trim()
    const low = a.toLowerCase()
    if (a === '*' || low === 'any') return { outcome: 'match' }
    const cidr = a.includes('/') ? tryParseCidr(a) : tryParseIp(a) ? tryParseCidr(`${a}/${tryParseIp(a)!.version === 4 ? 32 : 128}`) : undefined
    if (cidr) {
      if (cidr.version === ep.ip.version && containsIp(cidr, ep.ip)) return { outcome: 'match' }
      continue
    }
    if (low === 'virtualnetwork') {
      if (vnetSpace.tag.some((c) => c.version === ep.ip.version && containsIp(c, ep.ip))) return { outcome: 'match' }
      continue
    }
    if (low === 'azureloadbalancer') {
      if (AZURE_PLATFORM.some((c) => c.version === ep.ip.version && containsIp(c, ep.ip))) return { outcome: 'match' }
      continue
    }
    if (low === 'internet') {
      // Azure's Internet tag: public address space outside the virtual network.
      const inside = vnetSpace.networks.some((c) => c.version === ep.ip.version && containsIp(c, ep.ip))
      const priv = PRIVATE.some((c) => c.version === ep.ip.version && containsIp(c, ep.ip))
      if (!inside && !priv) return { outcome: 'match' }
      continue
    }
    const prefixes = tags?.(a)
    if (!prefixes) {
      unknown.push(a)
      continue
    }
    if (prefixes.some((c) => c.version === ep.ip.version && containsIp(c, ep.ip))) return { outcome: 'match' }
  }
  if (unknown.length)
    return {
      outcome: 'unknown',
      reason: `${unknown.join(', ')} ${unknown.length === 1 ? 'is a service tag' : 'are service tags'} ${tags ? 'not in the loaded list' : 'and no service tag list is loaded'}`,
    }
  return { outcome: 'no', reason: `${ep.text} is not in ${list.join(', ') || 'the list'}` }
}

function portIn(list: string[], port: number | undefined): boolean {
  return list.some((p) => {
    if (p.trim() === '*') return true
    if (port === undefined) return false
    const m = /^(\d+)(?:-(\d+))?$/.exec(p.trim())
    return !!m && Number(m[1]) <= port && port <= Number(m[2] ?? m[1])
  })
}

function checkRule(rule: NsgRule, flow: Flow, src: Endpoint, dst: Endpoint, vnetSpace: VnetSpace, tags: TagResolver | undefined): RuleCheck {
  const proto = rule.protocol.toLowerCase()
  if (proto !== '*' && proto !== 'any' && (flow.protocol === 'Any' || proto !== flow.protocol.toLowerCase()))
    return { rule, outcome: 'no', reason: flow.protocol === 'Any' ? `only ${rule.protocol}; the flow's protocol is any` : `protocol is ${rule.protocol}` }
  if (rule.usesAsgs) return { rule, outcome: 'unknown', reason: 'uses application security groups, which the imports do not resolve' }
  if (flow.protocol !== 'Icmp') {
    if (!portIn(rule.destinationPorts, flow.port)) return { rule, outcome: 'no', reason: `port ${flow.port} is not in ${rule.destinationPorts.join(', ')}` }
    if (!portIn(rule.sourcePorts, flow.sourcePort))
      return flow.sourcePort === undefined
        ? { rule, outcome: 'unknown', reason: `limits source ports to ${rule.sourcePorts.join(', ')}; the flow's source port isn't given` }
        : { rule, outcome: 'no', reason: `source port ${flow.sourcePort} is not in ${rule.sourcePorts.join(', ')}` }
  }
  const s = addressIn(rule.sources, src, vnetSpace, tags)
  if (s.outcome !== 'match') return { rule, outcome: s.outcome, reason: `source: ${s.reason}` }
  const d = addressIn(rule.destinations, dst, vnetSpace, tags)
  if (d.outcome !== 'match') return { rule, outcome: d.outcome, reason: `destination: ${d.reason}` }
  return { rule, outcome: 'match' }
}

function evaluateNsg(
  nsg: Nsg,
  at: string,
  direction: 'Inbound' | 'Outbound',
  flow: Flow,
  src: Endpoint,
  dst: Endpoint,
  vnet: Vnet | undefined,
  e: Estate,
  tags?: TagResolver,
): NsgPass {
  const vnetSpace = virtualNetwork(e, vnet)
  const rules = nsg.rules.filter((r) => r.direction === direction).sort((a, b) => a.priority - b.priority)
  const checked: RuleCheck[] = []
  for (const rule of rules) {
    const c = checkRule(rule, flow, src, dst, vnetSpace, tags)
    checked.push(c)
    if (c.outcome === 'match') return { nsg, at, direction, checked, decided: rule }
    if (c.outcome === 'unknown') return { nsg, at, direction, checked, undetermined: `${rule.name} (${rule.priority}) ${c.reason}` }
  }
  return { nsg, at, direction, checked }
}

/** The NSGs on a flow's way, in the order Azure applies them. */
function nsgsOnTheWay(e: Estate, ep: Endpoint, direction: 'Outbound' | 'Inbound'): { nsg: Nsg; at: string }[] {
  const byId = (id: string) => e.nsgs.find((n) => n.id === id)
  const subnetNsg = ep.subnet && (byId(ep.subnet.nsgId) ?? e.nsgs.find((n) => n.subnetIds.includes(ep.subnet!.id)))
  const nicNsg = ep.nic?.nsgId ? byId(ep.nic.nsgId) : undefined
  const subnet = subnetNsg && { nsg: subnetNsg, at: `subnet ${ep.subnet!.name} in ${ep.vnet?.name ?? '?'}` }
  const nic = nicNsg && { nsg: nicNsg, at: `NIC ${ep.nic!.name}` }
  const order = direction === 'Outbound' ? [nic, subnet] : [subnet, nic]
  return order.filter((x): x is { nsg: Nsg; at: string } => !!x)
}

export function evaluateFlow(e: Estate, flow: Flow, tags?: TagResolver): Evaluation {
  const src = locate(e, flow.source)
  const dst = locate(e, flow.destination)
  if (!src) return { verdict: { kind: 'error', message: `Source "${flow.source}" is not an IP address.` }, notes: [] }
  if (!dst) return { source: src, verdict: { kind: 'error', message: `Destination "${flow.destination}" is not an IP address.` }, notes: [] }
  if (src.ip.version !== dst.ip.version)
    return { source: src, destination: dst, verdict: { kind: 'error', message: 'Source and destination are different IP versions.' }, notes: [] }

  const notes: string[] = []
  const describe = (ep: Endpoint, what: string) => {
    if (!ep.vnet) notes.push(`The ${what} ${ep.text} is in no imported VNet, so no NSG applies on its side.`)
    else if (!ep.subnet) notes.push(`The ${what} ${ep.text} is in ${ep.vnet.name} but in no subnet.`)
  }
  describe(src, 'source')
  describe(dst, 'destination')

  const passes: NsgPass[] = [
    ...nsgsOnTheWay(e, src, 'Outbound').map(({ nsg, at }) => evaluateNsg(nsg, at, 'Outbound', flow, src, dst, src.vnet, e, tags)),
    ...nsgsOnTheWay(e, dst, 'Inbound').map(({ nsg, at }) => evaluateNsg(nsg, at, 'Inbound', flow, src, dst, dst.vnet, e, tags)),
  ]
  if (!passes.length && (src.vnet || dst.vnet)) notes.push('No NSG on either side: nothing filters this flow at the NSG level.')
  if (src.vnet && dst.vnet && src.vnet.id !== dst.vnet.id)
    notes.push('Between VNets the traffic may also pass a firewall or NVA, by the route tables; this only covers the NSGs.')

  for (const p of passes) {
    if (p.undetermined) return { source: src, destination: dst, verdict: { kind: 'unknown', why: `${p.nsg.name}: ${p.undetermined}`, passes }, notes }
    if (!p.decided || p.decided.access === 'Deny') return { source: src, destination: dst, verdict: { kind: 'denied', by: p, passes }, notes }
  }
  return { source: src, destination: dst, verdict: { kind: 'allowed', passes }, notes }
}
