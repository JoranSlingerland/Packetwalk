/**
 * Private endpoint and private DNS checks: whether the names of private
 * endpoints resolve to them, from the VNets that need them.
 */
import { containsIp, tryParseIp } from '../ip'
import type { Check, Finding } from './checks'
import type { Vnet } from './estate'

const isPrivateLink = (zone: string) => zone.toLowerCase().startsWith('privatelink.')

const endpointStateCheck: Check = {
  id: 'pe-connection',
  area: 'Private DNS',
  title: 'Private endpoints not approved',
  about:
    'A private endpoint carries traffic only once the service owner approves its connection. Pending means nobody approved it yet (manual connections wait for that); Rejected or Disconnected means the service turned it down or removed it.',
  needs: ['private-endpoints'],
  run: (e) =>
    e.endpoints.flatMap((p) =>
      p.targets
        .filter((t) => t.status && t.status !== 'Approved')
        .map((t) => ({
          severity: t.status === 'Pending' ? ('warning' as const) : ('error' as const),
          message: `${p.name} to ${t.id.split('/').pop()}${t.groupIds.length ? ` (${t.groupIds.join(', ')})` : ''} is ${t.status}${t.manual ? ', a manual connection' : ''}: no traffic flows until it is approved.`,
        })),
    ),
}

const endpointRecordCheck: Check = {
  id: 'pe-dns-record',
  area: 'Private DNS',
  title: 'Private endpoints without a DNS record',
  about:
    "A private endpoint's address has to be in a privatelink zone, or clients keep resolving the service's public address and skip the endpoint. Usually a DNS zone group on the endpoint writes the record; a missing one means it was never set up or was removed.",
  needs: ['private-endpoints', 'private-dns-records'],
  run(e) {
    const recorded = new Set(e.records.filter((r) => isPrivateLink(r.zone)).flatMap((r) => r.ips))
    const findings: Finding[] = []
    for (const p of e.endpoints) {
      const missing = p.dns.filter((d) => d.ips.length && !d.ips.some((ip) => recorded.has(ip)))
      for (const d of missing)
        findings.push({ severity: 'warning', message: `${p.name}: ${d.fqdn || 'its name'} (${d.ips.join(', ')}) has no A record in any privatelink zone.` })
    }
    return findings
  },
}

const staleRecordCheck: Check = {
  id: 'dns-record-stale',
  area: 'Private DNS',
  title: 'DNS records pointing at nothing',
  about:
    'A records in private zones whose address no NIC holds, often left behind when a private endpoint was deleted. Clients resolve the name and connect to nothing, or later to whatever gets that address next.',
  needs: ['private-dns-records', 'nics'],
  uses: ['vnets', 'firewalls', 'load-balancers'],
  run(e) {
    const held = new Set([...e.nics.map((n) => n.ip), ...e.firewalls.map((f) => f.ip), ...e.frontends.map((f) => f.ip)])
    const findings: Finding[] = []
    for (const r of e.records) {
      const loose = r.ips.filter((ip) => !held.has(ip))
      // With the VNets imported, only judge addresses inside them: others may be on-prem.
      const judged = e.imported.has('vnets')
        ? loose.filter((ip) => {
            const a = tryParseIp(ip)
            return a && e.vnets.some((v) => v.spaces.some((s) => containsIp(s, a)))
          })
        : loose
      if (judged.length)
        findings.push({ severity: 'error', message: `${r.name}.${r.zone} points at ${judged.join(', ')}, which no NIC, firewall or load balancer holds.` })
    }
    return findings
  },
}

const unlinkedZoneCheck: Check = {
  id: 'dns-zone-unlinked',
  area: 'Private DNS',
  title: 'Private DNS zones linked to no VNet',
  about: 'A private DNS zone answers only in the VNets linked to it. With no link, nothing can resolve its records.',
  needs: ['private-dns-zones'],
  uses: ['private-dns-records'],
  run(e) {
    const records = (zone: string) => e.records.filter((r) => r.zone.toLowerCase() === zone.toLowerCase()).length
    return e.zones
      .filter((z) => !z.links.length)
      .map((z) => {
        if (!e.imported.has('private-dns-records')) return { severity: 'warning' as const, message: `${z.name} is linked to no VNet.` }
        const n = records(z.name)
        return n
          ? { severity: 'warning' as const, message: `${z.name} is linked to no VNet; its ${n} record${n === 1 ? '' : 's'} can't be resolved.` }
          : { severity: 'info' as const, message: `${z.name} is linked to no VNet and holds no records.` }
      })
  },
}

const reachCheck: Check = {
  id: 'dns-zone-reach',
  area: 'Private DNS',
  title: "VNets that can't resolve the private zones",
  about:
    'A VNet resolves private zones through its DNS server. With Azure-provided DNS that is the VNet itself, so the zones have to be linked to it. With a custom DNS server in Azure (such as a DNS Private Resolver in the hub), the zones have to be linked to the VNet the server is in. Otherwise private endpoint names resolve to public addresses. Only VNets with a peering are checked, and only zones that hold records; DNS servers outside Azure are not.',
  needs: ['vnets', 'private-dns-zones', 'private-dns-records', 'peerings'],
  run(e) {
    const withRecords = new Set(e.records.map((r) => r.zone.toLowerCase()))
    const used = e.zones.filter((z) => isPrivateLink(z.name) && withRecords.has(z.name.toLowerCase()))
    const peered = new Set(e.peerings.map((p) => p.vnetId))
    // Spokes usually share a DNS server: look each one up once.
    const holding = new Map<string, Vnet | undefined>()
    const vnetHolding = (ip: string): Vnet | undefined => {
      if (!holding.has(ip)) {
        const a = tryParseIp(ip)
        holding.set(ip, a ? e.vnets.find((v) => v.spaces.some((s) => containsIp(s, a))) : undefined)
      }
      return holding.get(ip)
    }
    const findings: Finding[] = []
    for (const v of e.vnets.filter((x) => peered.has(x.id))) {
      const resolver = v.dnsServers.length ? vnetHolding(v.dnsServers[0]!) : v
      if (!resolver) continue
      const missing = used.filter((z) => !z.links.includes(resolver.id))
      if (!missing.length) continue
      const via = resolver === v ? 'uses Azure-provided DNS, but' : `resolves through ${v.dnsServers[0]} in ${resolver.name}, but that VNet`
      findings.push({
        severity: 'warning',
        message: `${v.name} ${via} isn't linked to ${missing.map((z) => z.name).join(', ')}: those names resolve to public addresses there.`,
      })
    }
    return findings
  },
}

export const DNS_CHECKS: Check[] = [staleRecordCheck, endpointRecordCheck, endpointStateCheck, reachCheck, unlinkedZoneCheck]
