/**
 * NSG checks: rules and attachments read from the imported NSGs. Rules that
 * use application security groups are left out of comparisons, since the
 * imports don't say which addresses an ASG holds.
 */
import { containsCidr, tryParseCidr, tryParseIp } from '../ip'
import type { Check, Finding } from './checks'
import type { NsgRule, Subnet } from './estate'

/** Subnets that take no NSG, or where Azure manages access itself. */
const NO_NSG = new Set(['gatewaysubnet', 'azurefirewallsubnet', 'azurefirewallmanagementsubnet', 'routeserversubnet', 'azurebastionsubnet'])

const ANY = new Set(['*', 'any', '0.0.0.0/0', '::/0', 'internet'])
const isAny = (a: string) => a === '*' || a.toLowerCase() === 'any' || a === '0.0.0.0/0' || a === '::/0'

/** A prefix, a bare address as a /32 or /128, or undefined for a service tag. */
function asCidr(a: string) {
  if (a.includes('/')) return tryParseCidr(a)
  const ip = tryParseIp(a)
  return ip ? tryParseCidr(`${a}/${ip.version === 4 ? 32 : 128}`) : undefined
}

/** Whether address a takes in all of b: any, a containing prefix, or the same tag. */
function addressCovers(a: string, b: string): boolean {
  if (isAny(a)) return true
  if (isAny(b)) return false
  const ca = asCidr(a)
  const cb = asCidr(b)
  if (ca && cb) return ca.version === cb.version && containsCidr(ca, cb)
  return a.toLowerCase() === b.toLowerCase()
}

const range = (p: string): [number, number] | undefined => {
  if (p === '*') return [0, 65535]
  const m = /^(\d+)(?:-(\d+))?$/.exec(p.trim())
  return m ? [Number(m[1]), Number(m[2] ?? m[1])] : undefined
}
function portCovers(a: string, b: string): boolean {
  const ra = range(a)
  const rb = range(b)
  return !!ra && !!rb && ra[0] <= rb[0] && rb[1] <= ra[1]
}

const all = (a: string[], b: string[], covers: (x: string, y: string) => boolean) => b.every((y) => a.some((x) => covers(x, y)))

/** Whether rule a matches every packet rule b matches. */
function ruleCovers(a: NsgRule, b: NsgRule): boolean {
  return (
    (a.protocol === '*' || a.protocol.toLowerCase() === b.protocol.toLowerCase()) &&
    all(a.sources, b.sources, addressCovers) &&
    all(a.destinations, b.destinations, addressCovers) &&
    all(a.sourcePorts, b.sourcePorts, portCovers) &&
    all(a.destinationPorts, b.destinationPorts, portCovers)
  )
}

const shadowCheck: Check = {
  id: 'nsg-shadowed',
  area: 'NSGs',
  title: 'Rules that never apply',
  about:
    'A rule that a rule with a higher priority (a lower number) in the same NSG and direction already matches in full. It never decides anything: when its action differs, the NSG does not do what the rule says. Rules with application security groups are not compared.',
  needs: ['nsgs'],
  run(e) {
    const findings: Finding[] = []
    for (const n of e.nsgs) {
      const rules = n.rules.filter((r) => !r.isDefault && !r.usesAsgs).sort((a, b) => a.priority - b.priority)
      rules.forEach((b, i) => {
        const a = rules.slice(0, i).find((x) => x.direction === b.direction && ruleCovers(x, b))
        if (!a) return
        findings.push(
          a.access === b.access
            ? {
                severity: 'info',
                message: `${n.name}: ${b.name} (${b.priority}) adds nothing; ${a.name} (${a.priority}) already ${a.access === 'Allow' ? 'allows' : 'denies'} all of it.`,
              }
            : {
                severity: 'warning',
                message: `${n.name}: ${b.name} (${b.priority}, ${b.access}) never applies; ${a.name} (${a.priority}) ${a.access === 'Allow' ? 'allows' : 'denies'} all of it first.`,
              },
        )
      })
    }
    return findings
  },
}

const MANAGEMENT: [number, string][] = [
  [22, 'SSH'],
  [3389, 'RDP'],
  [5985, 'WinRM'],
  [5986, 'WinRM'],
  [1433, 'SQL Server'],
  [3306, 'MySQL'],
  [5432, 'PostgreSQL'],
]

const openInboundCheck: Check = {
  id: 'nsg-open-inbound',
  area: 'NSGs',
  title: 'Management ports open to the internet',
  about:
    'Inbound allow rules from any source or the Internet tag on management and database ports (SSH, RDP, WinRM, SQL), or on every port. Those are the ports scanners try first; reach them through Bastion, a VPN or the firewall instead. Only rules that are not already overruled by a deny above them count.',
  needs: ['nsgs'],
  run(e) {
    const findings: Finding[] = []
    for (const n of e.nsgs) {
      const inbound = n.rules.filter((r) => r.direction === 'Inbound' && !r.usesAsgs).sort((a, b) => a.priority - b.priority)
      inbound.forEach((r, i) => {
        if (r.access !== 'Allow' || r.isDefault || !r.sources.some((s) => ANY.has(s.toLowerCase()))) return
        if (!['*', 'tcp'].includes(r.protocol.toLowerCase())) return
        if (inbound.slice(0, i).some((x) => x.access === 'Deny' && ruleCovers(x, r))) return
        if (r.destinationPorts.some((p) => p === '*' || p === '0-65535')) {
          findings.push({ severity: 'error', message: `${n.name}: ${r.name} (${r.priority}) allows every port from ${r.sources.join(', ')}.` })
          return
        }
        const open = MANAGEMENT.filter(([port]) => r.destinationPorts.some((p) => portCovers(p, String(port))))
        if (open.length)
          findings.push({
            severity: 'error',
            message: `${n.name}: ${r.name} (${r.priority}) allows ${[...new Set(open.map(([port, name]) => `${name} (${port})`))].join(', ')} from ${r.sources.join(', ')}.`,
          })
      })
    }
    return findings
  },
}

const missingCheck: Check = {
  id: 'nsg-missing',
  area: 'NSGs',
  title: 'Subnets without an NSG',
  about:
    "Subnets with no NSG of their own, where not every NIC has one either: anything that can route to them reaches every port. The gateway, firewall, Route Server and Bastion subnets are left out; Azure manages those or they don't take an NSG.",
  needs: ['nsgs', 'vnets'],
  uses: ['nics'],
  run(e) {
    const onSubnet = new Set(e.nsgs.flatMap((n) => n.subnetIds))
    const nicsIn = (s: Subnet) => e.nics.filter((n) => n.subnetId === s.id)
    return e.vnets.flatMap((v) =>
      v.subnets
        .filter((s) => !NO_NSG.has(s.name.toLowerCase()) && !onSubnet.has(s.id) && !s.nsgId)
        .filter((s) => {
          const nics = nicsIn(s)
          return !nics.length || nics.some((n) => !n.nsgId)
        })
        .map((s) => ({
          severity: 'warning' as const,
          message: `${s.name} in ${v.name} has no NSG${nicsIn(s).some((n) => n.nsgId) ? ', and not all its NICs have one' : ''}.`,
        })),
    )
  },
}

const unusedCheck: Check = {
  id: 'nsg-unused',
  area: 'NSGs',
  title: 'NSGs attached to nothing',
  about: 'An NSG on no subnet and no NIC filters nothing. Often a leftover, or one that was meant to be attached and never was.',
  needs: ['nsgs'],
  run: (e) =>
    e.nsgs
      .filter((n) => !n.subnetIds.length && !n.nicIds.length)
      .map((n) => ({ severity: 'info' as const, message: `${n.name} is attached to no subnet or NIC.` })),
}

export const NSG_CHECKS: Check[] = [openInboundCheck, shadowCheck, missingCheck, unusedCheck]
