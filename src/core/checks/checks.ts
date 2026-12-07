/**
 * Estate checks: findings from the imported Azure config alone, each naming
 * the resources and the reason. A check runs only when the imports it needs
 * are there; without them it is skipped, never passed.
 */
import { containsIp, formatCidr, lastAddress, overlaps, tryParseIp, usableHosts, type Cidr } from '../ip'
import { vnetOf, type Estate } from './estate'
import { DNS_CHECKS } from './dns'
import { NSG_CHECKS } from './nsg'
import { ROUTING_CHECKS } from './routing'

export type Severity = 'error' | 'warning' | 'info'
export type Area = 'Addressing' | 'Peering' | 'Routing' | 'NSGs' | 'Private DNS'

export interface Finding {
  severity: Severity
  message: string
}

export interface Check {
  id: string
  area: Area
  title: string
  /** What the check looks for and why it matters. */
  about: string
  /** Query results the check cannot run without. */
  needs: string[]
  /** Query results it reads when they are there. */
  uses?: string[]
  run: (estate: Estate) => Finding[]
}

export interface CheckResult {
  check: Check
  /** Needed imports that are missing; the check was skipped when any are. */
  missing: string[]
  /** Optional imports that are missing, so their part wasn't covered. */
  notCovered: string[]
  findings: Finding[]
}

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 }

/** Who holds an address block, for the overlap check. */
interface Owner {
  key: string
  label: string
  kind: 'vnet' | 'site' | 'hub'
  blocks: Cidr[]
}

/**
 * The pairs of owners (by index, lower first, in order) with at least one
 * overlapping block. CIDR blocks are nested or disjoint, so sorted by start a
 * block can only overlap the blocks still open when it starts: a sweep, not a
 * comparison of every pair, which matters with thousands of VNets.
 */
function overlappingPairs(owners: Owner[]): [number, number][] {
  const blocks = owners
    .flatMap((o, i) => o.blocks.map((c) => ({ i, c, end: lastAddress(c).value })))
    .sort((x, y) => x.c.version - y.c.version || (x.c.network < y.c.network ? -1 : x.c.network > y.c.network ? 1 : x.c.prefix - y.c.prefix))
  const found = new Set<string>()
  let open: typeof blocks = []
  for (const b of blocks) {
    open = open.filter((o) => o.c.version === b.c.version && o.end >= b.c.network)
    for (const o of open) if (o.i !== b.i) found.add(o.i < b.i ? `${o.i}|${b.i}` : `${b.i}|${o.i}`)
    open.push(b)
  }
  return [...found].map((k) => k.split('|').map(Number) as [number, number]).sort((x, y) => x[0] - y[0] || x[1] - y[1])
}

const overlapCheck: Check = {
  id: 'overlaps',
  area: 'Addressing',
  title: 'Address overlaps',
  about:
    'VNets, on-prem ranges (local network gateways and vWAN VPN sites) and vWAN hubs that share addresses. Overlapping networks cannot be peered, and an on-prem range that overlaps a VNet makes routes to one of them win over the other.',
  needs: ['vnets'],
  uses: ['peerings', 'hybrid', 'vwan-sites', 'vwan-hubs'],
  run(e) {
    const owners: Owner[] = [
      ...e.vnets.map((v) => ({ key: v.id, label: `VNet ${v.name}`, kind: 'vnet' as const, blocks: v.spaces })),
      ...e.sites.map((s) => ({
        key: s.id,
        label: `${s.kind === 'VPN site' ? 'VPN site' : 'Local network gateway'} ${s.name}`,
        kind: 'site' as const,
        blocks: s.prefixes,
      })),
      ...e.hubs.map((h) => ({ key: h.id, label: `vWAN hub ${h.name}`, kind: 'hub' as const, blocks: h.prefixes })),
    ]
    const peerings = new Set(e.peerings.map((p) => `${p.vnetId}|${p.remoteVnetId}`))
    const peered = (a: string, b: string) => peerings.has(`${a}|${b}`) || peerings.has(`${b}|${a}`)
    const findings: Finding[] = []
    for (const [i, j] of overlappingPairs(owners)) {
      const [a, b] = [owners[i]!, owners[j]!]
      const pairs = a.blocks.flatMap((x) =>
        b.blocks.filter((y) => x.version === y.version && overlaps(x, y)).map((y) => `${formatCidr(x)} and ${formatCidr(y)}`),
      )
      if (!pairs.length) continue
      const kinds = new Set([a.kind, b.kind])
      let severity: Severity = 'error'
      let why = ''
      if (a.kind === 'vnet' && b.kind === 'vnet') {
        severity = peered(a.key, b.key) ? 'error' : 'warning'
        why = peered(a.key, b.key) ? 'They are peered, which Azure does not allow with overlapping space.' : 'They can never be peered or routed to each other.'
      } else if (kinds.has('site') && kinds.size === 1) {
        severity = 'warning'
        why = 'Both on-prem ranges are reached through Azure; routes to one of them shadow the other.'
      } else why = 'Routes to one of them shadow the other: some addresses become unreachable.'
      findings.push({ severity, message: `${a.label} and ${b.label} overlap: ${pairs.join('; ')}. ${why}` })
    }
    return findings
  },
}

const subnetUsageCheck: Check = {
  id: 'subnet-usage',
  area: 'Addressing',
  title: 'Subnets nearly full',
  about:
    'IPv4 subnets where NIC addresses use 80% or more of the usable addresses (Azure keeps five per subnet). Other services, such as AKS pods or scale sets that grow, need room too.',
  needs: ['vnets', 'nics'],
  run(e) {
    const findings: Finding[] = []
    for (const v of e.vnets)
      for (const s of v.subnets)
        for (const p of s.prefixes.filter((x) => x.version === 4)) {
          const used = e.nics.filter((n) => {
            const ip = n.subnetId === s.id ? tryParseIp(n.ip) : undefined
            return ip !== undefined && containsIp(p, ip)
          }).length
          const usable = Number(usableHosts(4, p.prefix, 'azure'))
          if (usable <= 0 || used / usable < 0.8) continue
          findings.push({
            severity: used >= usable ? 'error' : 'warning',
            message: `${s.name} in ${v.name} (${formatCidr(p)}): ${used} of ${usable} usable addresses taken by NICs${used >= usable ? '; no room for another' : ''}.`,
          })
        }
    return findings
  },
}

const dnsServerCheck: Check = {
  id: 'dns-servers',
  area: 'Addressing',
  title: 'DNS servers nothing holds',
  about:
    'Custom DNS servers set on a VNet that point into an Azure subnet where no NIC, Azure Firewall or DNS Private Resolver holds the address. Name resolution in that VNet then fails. Servers outside Azure (on-prem) are not checked.',
  needs: ['vnets', 'nics'],
  uses: ['firewalls'],
  run(e) {
    const held = new Set([...e.nics.map((n) => n.ip), ...e.firewalls.map((f) => f.ip)])
    const subnets = e.vnets.flatMap((v) => v.subnets.map((s) => ({ v, s })))
    const findings: Finding[] = []
    for (const v of e.vnets)
      for (const server of v.dnsServers) {
        const ip = tryParseIp(server)
        if (!ip) {
          findings.push({ severity: 'warning', message: `${v.name} has DNS server "${server}", which is not an IP address.` })
          continue
        }
        if (held.has(server)) continue
        const home = subnets.find(({ s }) => s.prefixes.some((p) => containsIp(p, ip)))
        if (home) {
          if (home.s.delegations.some((d) => d.toLowerCase() === 'microsoft.network/dnsresolvers')) continue
          findings.push({
            severity: 'error',
            message: `${v.name} uses DNS server ${server}, in ${home.s.name} of ${home.v.name}, but no NIC, firewall or DNS resolver holds it.`,
          })
        } else if (e.vnets.some((x) => x.spaces.some((p) => containsIp(p, ip))))
          findings.push({ severity: 'error', message: `${v.name} uses DNS server ${server}, inside a VNet's address space but in no subnet.` })
      }
    return findings
  },
}

const peeringConnectedCheck: Check = {
  id: 'peering-connected',
  area: 'Peering',
  title: 'Peerings not connected',
  about:
    'A peering carries traffic only when both sides exist and it shows Connected. Initiated means the other side was never created; Disconnected means the other side was deleted, and this side has to be deleted and created again.',
  needs: ['peerings'],
  run(e) {
    const known = new Set([...e.vnets.map((v) => v.id), ...e.peerings.map((p) => p.vnetId)])
    const sides = new Set(e.peerings.map((p) => `${p.vnetId}|${p.remoteVnetId}`))
    const findings: Finding[] = []
    for (const p of e.peerings) {
      if (p.state && p.state !== 'Connected') {
        findings.push({ severity: 'error', message: `${p.name} on ${p.vnet} is ${p.state}: no traffic flows over it.` })
        continue
      }
      // Only judge the other side when it was imported: a vWAN hub's VNet, or one in another tenant, never is.
      if (known.has(p.remoteVnetId) && !sides.has(`${p.remoteVnetId}|${p.vnetId}`))
        findings.push({ severity: 'error', message: `${p.name} on ${p.vnet} has no peering back from the other VNet, so traffic can't flow.` })
    }
    return findings
  },
}

const peeringSyncCheck: Check = {
  id: 'peering-sync',
  area: 'Peering',
  title: 'Peerings out of sync',
  about:
    "After an address space change on one side, the other side keeps the old ranges until the peering is synced (in the portal, or az network vnet peering sync). Until then the new ranges aren't reachable over the peering.",
  needs: ['peerings'],
  run: (e) =>
    e.peerings
      .filter((p) => p.state === 'Connected' && p.syncLevel && p.syncLevel !== 'FullyInSync')
      .map((p) => ({
        severity: 'warning' as const,
        message: `${p.name} on ${p.vnet} is ${p.syncLevel}: sync it so both sides see the current address space.`,
      })),
}

const peeringGatewayCheck: Check = {
  id: 'peering-gateways',
  area: 'Peering',
  title: 'Remote gateways that are not offered',
  about:
    'A spoke that uses the remote gateway reaches on-prem through the hub only if the hub side allows gateway transit and the hub has a VPN or ExpressRoute gateway. A VNet can use remote gateways over one peering only, and not while it has a gateway of its own.',
  needs: ['peerings'],
  uses: ['hybrid'],
  run(e) {
    const findings: Finding[] = []
    const withGateway = new Set(e.gateways.map((g) => g.vnetId))
    const using = e.peerings.filter((p) => p.useRemoteGateways)
    const sides = new Map(e.peerings.map((p) => [`${p.vnetId}|${p.remoteVnetId}`, p]))
    for (const p of using) {
      const back = sides.get(`${p.remoteVnetId}|${p.vnetId}`)
      if (back && !back.allowGatewayTransit)
        findings.push({
          severity: 'error',
          message: `${p.vnet} uses remote gateways over ${p.name}, but ${back.vnet} doesn't allow gateway transit on ${back.name}.`,
        })
      if (back && e.imported.has('hybrid') && !withGateway.has(p.remoteVnetId))
        findings.push({ severity: 'error', message: `${p.vnet} uses remote gateways over ${p.name}, but ${back.vnet} has no VPN or ExpressRoute gateway.` })
      if (e.imported.has('hybrid') && withGateway.has(p.vnetId))
        findings.push({ severity: 'error', message: `${p.vnet} uses remote gateways over ${p.name} while it has a gateway of its own.` })
    }
    const byVnet = new Map<string, typeof using>()
    for (const p of using) {
      const list = byVnet.get(p.vnetId) ?? []
      list.push(p)
      byVnet.set(p.vnetId, list)
    }
    for (const ps of byVnet.values())
      if (ps.length > 1)
        findings.push({
          severity: 'error',
          message: `${ps[0]!.vnet} uses remote gateways on ${ps.length} peerings (${ps.map((p) => p.name).join(', ')}); only one is allowed.`,
        })
    return findings
  },
}

const peeringForwardingCheck: Check = {
  id: 'peering-forwarding',
  area: 'Peering',
  title: 'Forwarded traffic refused',
  about:
    'When a VNet holds something that forwards traffic (a NIC with IP forwarding, such as an NVA, or an Azure Firewall), VNets peered with it must allow forwarded traffic on their side, or the packets it forwards to them are dropped.',
  needs: ['peerings', 'nics'],
  uses: ['firewalls'],
  run(e) {
    const forwarders = new Map<string, string[]>()
    const add = (vnetId: string, what: string) => forwarders.set(vnetId, [...(forwarders.get(vnetId) ?? []), what])
    for (const n of e.nics.filter((x) => x.ipForwarding && x.subnetId)) add(vnetOf(n.subnetId), `${n.nic} (${n.ip})`)
    for (const f of e.firewalls.filter((x) => x.subnetId)) add(vnetOf(f.subnetId), `${f.name} (${f.ip})`)
    return e.peerings
      .filter((p) => !p.allowForwardedTraffic && forwarders.has(p.remoteVnetId))
      .map((p) => {
        const remote = e.peerings.find((b) => b.vnetId === p.remoteVnetId)?.vnet ?? 'the other VNet'
        return {
          severity: 'warning' as const,
          message: `${p.name} on ${p.vnet} doesn't allow forwarded traffic, but ${remote} forwards through ${[...new Set(forwarders.get(p.remoteVnetId))].join(', ')}.`,
        }
      })
  },
}

export const CHECKS: Check[] = [
  overlapCheck,
  subnetUsageCheck,
  dnsServerCheck,
  peeringConnectedCheck,
  peeringSyncCheck,
  peeringGatewayCheck,
  peeringForwardingCheck,
  ...ROUTING_CHECKS,
  ...NSG_CHECKS,
  ...DNS_CHECKS,
]

export function runChecks(estate: Estate, checks = CHECKS): CheckResult[] {
  return checks.map((check) => {
    const missing = check.needs.filter((q) => !estate.imported.has(q))
    const notCovered = (check.uses ?? []).filter((q) => !estate.imported.has(q))
    const findings = missing.length ? [] : check.run(estate).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    return { check, missing, notCovered, findings }
  })
}
