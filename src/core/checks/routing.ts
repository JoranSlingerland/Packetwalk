/**
 * Routing checks: what the route tables say, read against the rest of the
 * estate. Only Azure's side: where the firewall or NVA sends traffic next is
 * its own config, which these checks don't read.
 */
import { lookupRoute } from '../analyze/route-lookup'
import { containsCidr, containsIp, firstAddress, formatCidr, overlaps, parseCidr, tryParseIp, type Cidr } from '../ip'
import type { NextHopType, Route } from '../model/route'
import type { Check, Finding, Severity } from './checks'
import type { Estate, RouteTable, Subnet, Vnet } from './estate'

/** Subnets Azure runs itself or that take no route table of ours. */
const SPECIAL = new Set(['gatewaysubnet', 'azurefirewallsubnet', 'azurefirewallmanagementsubnet', 'azurebastionsubnet', 'routeserversubnet'])
const isSpecial = (s: Subnet) => SPECIAL.has(s.name.toLowerCase())
const isGatewaySubnet = (s: Subnet) => s.name.toLowerCase() === 'gatewaysubnet'

/** Azure's system routes for private ranges outside the VNet: next hop None. */
const PRIVATE_DEFAULTS = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10'].map(parseCidr)
const DEFAULT_V4 = parseCidr('0.0.0.0/0')
const DEFAULT_V6 = parseCidr('::/0')

const label = (cidrs: Cidr[]) => cidrs.map(formatCidr).join(', ')

/** Lookups over the estate the routing checks share. */
function context(e: Estate) {
  const subnets = e.vnets.flatMap((vnet) => vnet.subnets.map((subnet) => ({ vnet, subnet })))
  const tableOf = (s: Subnet) => (s.routeTableId ? e.routeTables.find((t) => t.id === s.routeTableId) : undefined)
  const attached = (t: RouteTable) => subnets.filter(({ subnet }) => subnet.routeTableId === t.id)
  const vnetHolding = (ip: string) => {
    const a = tryParseIp(ip)
    return a ? e.vnets.find((v) => v.spaces.some((p) => containsIp(p, a))) : undefined
  }
  const connected = (vnetId: string) => e.peerings.filter((p) => p.vnetId === vnetId && (!p.state || p.state === 'Connected'))
  const peered = (a: string, b: string) => connected(a).some((p) => p.remoteVnetId === b)
  const gatewayVnet = (v: Vnet): string | undefined => {
    if (e.gateways.some((g) => g.vnetId === v.id)) return v.id
    const remote = connected(v.id).find((p) => p.useRemoteGateways)
    return remote && e.gateways.some((g) => g.vnetId === remote.remoteVnetId) ? remote.remoteVnetId : undefined
  }
  /** On-prem ranges a gateway in this VNet reaches: its connections' sites, or every local network gateway without them. */
  const onPremOf = (vnetId: string): Cidr[] => {
    const gateways = new Set(e.gateways.filter((g) => g.vnetId === vnetId).map((g) => g.id))
    const sites = e.connections.length
      ? new Set(e.connections.filter((c) => gateways.has(c.gatewayId)).map((c) => c.localGatewayId))
      : new Set(e.sites.filter((s) => s.kind === 'local network gateway').map((s) => s.id))
    return e.sites.filter((s) => sites.has(s.id)).flatMap((s) => s.prefixes)
  }

  /** The routes a subnet sees, as far as the imports tell: system, BGP from the gateway, and its route table. */
  const effectiveRoutes = (vnet: Vnet, subnet: Subnet): Route[] => {
    const table = tableOf(subnet)
    const route = (prefix: Cidr, nextHopType: NextHopType, source: Route['source'], nextHopIp?: string, name?: string): Route => ({
      prefix,
      prefixText: formatCidr(prefix),
      nextHopType,
      nextHopIp,
      source,
      state: 'Active',
      name,
    })
    const user = table?.routes.map((r) => ({ ...r, source: 'User' as const, state: 'Active' as const })) ?? []
    // A user default route to an appliance turns Azure's private-range and internet defaults Invalid.
    const overridden = (d: Cidr) => user.some((r) => r.prefix.version === d.version && r.prefix.prefix === 0)
    const routes: Route[] = [
      ...vnet.spaces.map((p) => route(p, 'VnetLocal', 'Default')),
      ...connected(vnet.id).flatMap((p) => p.remoteSpaces.map((c) => route(c, 'VNetPeering', 'Default'))),
      ...(overridden(DEFAULT_V4) ? [] : [route(DEFAULT_V4, 'Internet', 'Default'), ...PRIVATE_DEFAULTS.map((c) => route(c, 'None', 'Default'))]),
      ...(overridden(DEFAULT_V6) ? [] : [route(DEFAULT_V6, 'Internet', 'Default')]),
      ...user,
    ]
    const gw = gatewayVnet(vnet)
    if (gw && !table?.disableBgp) routes.push(...onPremOf(gw).map((c) => route(c, 'VirtualNetworkGateway', 'VirtualNetworkGateway')))
    return routes
  }

  return { subnets, tableOf, attached, vnetHolding, peered, onPremOf, effectiveRoutes }
}

const nextHopCheck: Check = {
  id: 'route-next-hop',
  area: 'Routing',
  title: 'Next hops that nothing holds',
  about:
    'A route to a virtual appliance sends traffic to an IP address. Something has to hold it: an Azure Firewall, a load balancer frontend in front of the NVAs (with an HA ports rule, so every port is forwarded), or an NVA NIC with IP forwarding on. Otherwise the traffic is dropped.',
  needs: ['route-tables', 'nics'],
  uses: ['vnets', 'load-balancers', 'firewalls'],
  run(e) {
    const findings: Finding[] = []
    const byConfig = new Map(e.nics.map((n) => [n.ipConfigId, n]))
    for (const t of e.routeTables)
      for (const r of t.routes.filter((x) => x.nextHopType === 'VirtualAppliance')) {
        const where = `${t.name} / ${r.name ?? r.prefixText} (${r.prefixText})`
        const ip = r.nextHopIp ?? ''
        if (!ip) {
          findings.push({ severity: 'error', message: `${where} goes to a virtual appliance without an IP address.` })
          continue
        }
        if (e.firewalls.some((f) => f.ip === ip)) continue
        const fe = e.frontends.find((f) => f.ip === ip)
        if (fe) {
          if (!fe.rules) {
            findings.push({
              severity: 'error',
              message: `${where} goes to ${ip}, frontend of ${fe.lb}, which has no load-balancing rule: nothing is forwarded.`,
            })
            continue
          }
          if (!fe.haPorts)
            findings.push({
              severity: 'warning',
              message: `${where} goes to ${ip}, frontend of ${fe.lb}, which has no HA ports rule: only the ports of its rules are forwarded, the rest is dropped.`,
            })
          const off = fe.backends.map((b) => byConfig.get(b)).filter((n) => n && !n.ipForwarding)
          if (off.length)
            findings.push({
              severity: 'error',
              message: `${where} goes to ${ip} on ${fe.lb}, but its backend ${off.map((n) => n!.nic).join(', ')} ${off.length === 1 ? 'has' : 'have'} IP forwarding off, so forwarded traffic is dropped.`,
            })
          if (!fe.backends.length) findings.push({ severity: 'error', message: `${where} goes to ${ip} on ${fe.lb}, which sends to no backend.` })
          continue
        }
        const nic = e.nics.find((n) => n.ip === ip)
        if (nic) {
          if (!nic.ipForwarding)
            findings.push({ severity: 'error', message: `${where} goes to ${ip} on ${nic.nic}, which has IP forwarding off, so forwarded traffic is dropped.` })
          continue
        }
        const a = tryParseIp(ip)
        const vnet = a && e.vnets.find((v) => v.spaces.some((p) => containsIp(p, a)))
        if (vnet) findings.push({ severity: 'error', message: `${where} goes to ${ip}, in ${vnet.name}, but no NIC, load balancer or firewall holds it.` })
        else if (!e.imported.has('vnets'))
          findings.push({ severity: 'warning', message: `${where} goes to ${ip}, which no imported NIC, load balancer or firewall holds.` })
      }
    return findings
  },
}

const unusedTableCheck: Check = {
  id: 'route-table-unused',
  area: 'Routing',
  title: 'Route tables attached to nothing',
  about: 'A route table attached to no subnet does nothing. Often a leftover, or a table that was meant to be attached and never was.',
  needs: ['route-tables', 'vnets'],
  run(e) {
    const { attached } = context(e)
    return e.routeTables.filter((t) => !attached(t).length).map((t) => ({ severity: 'info' as const, message: `${t.name} is attached to no subnet.` }))
  },
}

const gatewaySubnetCheck: Check = {
  id: 'route-gateway-subnet',
  area: 'Routing',
  title: 'Gateway subnet route tables',
  about:
    'A route table on the GatewaySubnet must keep gateway route propagation on, or the gateway loses the routes it learned from on-prem. It must not have a 0.0.0.0/0 route either: Azure does not support one there.',
  needs: ['route-tables', 'vnets'],
  run(e) {
    const { subnets, tableOf } = context(e)
    const findings: Finding[] = []
    for (const { vnet, subnet } of subnets.filter((x) => isGatewaySubnet(x.subnet))) {
      const t = tableOf(subnet)
      if (!t) continue
      if (t.disableBgp) findings.push({ severity: 'error', message: `${t.name} on the GatewaySubnet of ${vnet.name} turns gateway route propagation off.` })
      for (const r of t.routes.filter((x) => x.prefix.prefix === 0 && x.prefix.version === 4))
        findings.push({
          severity: 'error',
          message: `${t.name} on the GatewaySubnet of ${vnet.name} has a default route (${r.name ?? r.prefixText}), which Azure does not support there.`,
        })
    }
    return findings
  },
}

const siblingCheck: Check = {
  id: 'route-siblings',
  area: 'Routing',
  title: 'Subnets left out of routing',
  about:
    "A subnet without a route table in a VNet where the other subnets have one. Its traffic doesn't go through the firewall or NVA like its neighbours', and replies to traffic that came in through it take another way back.",
  needs: ['route-tables', 'vnets'],
  uses: ['nics'],
  run(e) {
    const forwarding = new Set(e.nics.filter((n) => n.ipForwarding).map((n) => n.subnetId))
    const findings: Finding[] = []
    for (const v of e.vnets) {
      const own = v.subnets.filter(
        (s) => !isSpecial(s) && !forwarding.has(s.id) && !s.delegations.some((d) => d.toLowerCase() === 'microsoft.network/dnsresolvers'),
      )
      const withTable = own.filter((s) => s.routeTableId)
      if (!withTable.length) continue
      for (const s of own.filter((x) => !x.routeTableId))
        findings.push({
          severity: 'warning',
          message: `${s.name} in ${v.name} has no route table, while ${withTable.map((x) => x.name).join(', ')} ${withTable.length === 1 ? 'has' : 'have'} one.`,
        })
    }
    return findings
  },
}

const describeHop = (r: Route) =>
  r.nextHopType === 'VnetLocal'
    ? 'straight within the VNet'
    : r.nextHopType === 'VNetPeering'
      ? 'straight over the peering'
      : r.nextHopType === 'VirtualNetworkGateway'
        ? r.source === 'User'
          ? 'to the gateway'
          : 'to the gateway (learned over BGP)'
        : r.nextHopType === 'Internet'
          ? 'to the internet'
          : r.nextHopType

const symmetryCheck: Check = {
  id: 'route-symmetry',
  area: 'Routing',
  title: 'One-way routes through an appliance',
  about:
    'When a route table sends traffic for a VNet through a firewall or NVA, the replies have to come back through one too. Otherwise a stateful firewall sees only half the conversation and drops it. For a route table on the GatewaySubnet the traffic comes from on-prem, so the replies are checked against the on-prem ranges. The routes a subnet sees are worked out from its route table, its peerings and the gateway.',
  needs: ['route-tables', 'vnets'],
  uses: ['peerings', 'hybrid'],
  run(e) {
    const { subnets, attached, vnetHolding, peered, onPremOf, effectiveRoutes } = context(e)
    // One finding per route and subnet that answers wrongly, listing the sources it answers wrongly to.
    // On-prem ranges that overlap a VNet are the overlap check's finding; routes to them say nothing here.
    const inAzure = (c: Cidr) => e.vnets.some((v) => v.spaces.some((s) => overlaps(s, c)))
    // One finding per route, VNet answering and way it answers, naming the subnets and sources involved.
    interface Group {
      severity: Severity
      table: string
      route: Route
      toVnet: string
      from: Map<string, Set<string>>
      to: Set<string>
      sources: Map<string, Cidr>
      tail: (to: string[], sources: string) => string
    }
    const found = new Map<string, Group>()
    for (const t of e.routeTables)
      for (const r of t.routes.filter((x) => x.nextHopType === 'VirtualAppliance' && x.prefix.prefix > 0 && x.nextHopIp)) {
        const applianceVnet = vnetHolding(r.nextHopIp!)
        if (!applianceVnet) continue
        const hop = tryParseIp(r.nextHopIp!)!
        for (const from of attached(t)) {
          const sources = isGatewaySubnet(from.subnet) ? onPremOf(from.vnet.id).filter((c) => !inAzure(c)) : from.subnet.prefixes
          for (const to of subnets) {
            if (to.vnet.id === from.vnet.id || isSpecial(to.subnet)) continue
            if (to.vnet.id !== applianceVnet.id && !peered(applianceVnet.id, to.vnet.id)) continue
            if (to.subnet.prefixes.some((p) => containsIp(p, hop))) continue
            if (!to.subnet.prefixes.some((p) => p.version === r.prefix.version && containsCidr(r.prefix, p))) continue
            const routes = effectiveRoutes(to.vnet, to.subnet)
            for (const src of sources.filter((c) => c.version === r.prefix.version)) {
              const back = lookupRoute(routes, firstAddress(src)).winner
              if (back?.nextHopType === 'VirtualAppliance') continue
              const verb = (subs: string[], one: string, many: string) => (subs.length === 1 ? one : many)
              const [severity, how, tail]: [Severity, string, Group['tail']] = !back
                ? ['error', 'none', (subs, x) => `${verb(subs, 'has', 'have')} no route back to ${x}: replies are dropped.`]
                : back.nextHopType === 'None'
                  ? [
                      'error',
                      `drop ${back.prefixText}`,
                      (subs, x) =>
                        `${verb(subs, 'drops', 'drop')} replies to ${x} (${back.name ? `route ${back.name}` : `Azure's default route ${back.prefixText}`} has next hop None).`,
                    ]
                  : ['warning', describeHop(back), (subs, x) => `${verb(subs, 'answers', 'answer')} ${x} ${describeHop(back)}, skipping the appliance.`]
              const key = `${t.id}|${r.prefixText}|${to.vnet.id}|${how}`
              const g = found.get(key) ?? { severity, table: t.name, route: r, toVnet: to.vnet.name, from: new Map(), to: new Set(), sources: new Map(), tail }
              g.from.set(from.vnet.name, (g.from.get(from.vnet.name) ?? new Set()).add(from.subnet.name))
              g.to.add(to.subnet.name)
              g.sources.set(formatCidr(src), src)
              found.set(key, g)
            }
          }
        }
      }
    return [...found.values()].map((g) => ({
      severity: g.severity,
      message: `${g.table} sends ${g.route.prefixText} from ${[...g.from].map(([v, subs]) => `${[...subs].join(', ')} in ${v}`).join('; ')} through ${g.route.nextHopIp}, but ${[...g.to].join(', ')} in ${g.toVnet} ${g.tail([...g.to], label([...g.sources.values()]))}`,
    }))
  },
}

const defaultRouteCheck: Check = {
  id: 'route-default',
  area: 'Routing',
  title: 'Route tables without a default route',
  about:
    "A route table in a spoke that sends some traffic to an appliance but has no 0.0.0.0/0 route: the spoke's internet traffic leaves directly instead of through the firewall. Fine when that is the design, so this is a note.",
  needs: ['route-tables', 'vnets'],
  run(e) {
    const { attached, vnetHolding } = context(e)
    return e.routeTables.flatMap((t) => {
      const toAppliance = t.routes.filter((r) => r.nextHopType === 'VirtualAppliance' && r.nextHopIp)
      const spokes = [...new Set(attached(t).map((a) => a.vnet))].filter((v) => toAppliance.some((r) => vnetHolding(r.nextHopIp!)?.id !== v.id))
      if (!spokes.length || t.routes.some((r) => r.prefix.version === 4 && r.prefix.prefix === 0)) return []
      return [
        {
          severity: 'info' as const,
          message: `${t.name} (in ${spokes.map((v) => v.name).join(', ')}) has no 0.0.0.0/0 route: internet traffic leaves without the firewall.`,
        },
      ]
    })
  },
}

export const ROUTING_CHECKS: Check[] = [nextHopCheck, symmetryCheck, siblingCheck, gatewaySubnetCheck, defaultRouteCheck, unusedTableCheck]
