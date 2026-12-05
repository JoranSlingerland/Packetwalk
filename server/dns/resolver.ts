import type * as packet from 'dns-packet'
import { classifyIp, tryParseIp } from '../../src/core/ip'
import type { DnsRecord, TraceStep } from '../../src/core/online/api'
import { displayName, toRecord } from './format'
import { ROOT_SERVERS } from './root-hints'
import type { DnsReply, DnsTransport } from './transport'

export interface NameServer {
  ip: string
  name?: string
}

interface Delegation {
  /** Lower case, no trailing dot; '' is the root. */
  zone: string
  nsNames: string[]
  servers: NameServer[]
  expires: number
}

export const normalizeName = (name: string) => name.trim().toLowerCase().replace(/\.$/, '')

/** name is zone itself or below it. */
export const isUnder = (name: string, zone: string) => zone === '' || name === zone || name.endsWith(`.${zone}`)

const MAX_CACHE_TTL_MS = 6 * 3600_000

/** Delegations learnt from referrals, so later lookups can skip the upper levels. */
export class DelegationCache {
  private map = new Map<string, Delegation>()
  private maxEntries: number

  constructor(maxEntries = 5000) {
    this.maxEntries = maxEntries
    this.map.set('', { zone: '', nsNames: ROOT_SERVERS.map((s) => s.name), servers: ROOT_SERVERS, expires: Infinity })
  }

  /** Zones learnt from referrals (the root hints not counted). */
  get size(): number {
    return this.map.size - 1
  }

  /** The deepest known delegation that covers name; the root at worst. */
  closest(name: string): Delegation {
    const now = Date.now()
    let n = name
    for (;;) {
      const d = this.map.get(n)
      if (d && d.expires > now && (d.servers.length > 0 || d.nsNames.length > 0)) return d
      if (n === '') return this.map.get('')!
      const dot = n.indexOf('.')
      n = dot === -1 ? '' : n.slice(dot + 1)
    }
  }

  set(d: Delegation) {
    if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value
      if (oldest) this.map.delete(oldest)
    }
    if (d.zone !== '') this.map.set(d.zone, d)
  }
}

/** Only public unicast IPv4 addresses get queried: a hostile referral can't point us inside a network. */
export function isQueryableServer(ip: string): boolean {
  const addr = tryParseIp(ip)
  return !!addr && addr.version === 4 && classifyIp(addr).category === 'public'
}

export interface ResolveResult {
  status: 'ok' | 'nxdomain' | 'nodata' | 'error'
  error?: string
  chain: { name: string; target: string; ttl: number }[]
  answers: DnsRecord[]
}

type WalkResult =
  | { kind: 'answer'; answers: DnsRecord[] }
  | { kind: 'cname'; target: string; ttl: number }
  | { kind: 'nxdomain' }
  | { kind: 'nodata' }
  | { kind: 'error'; error: string }

export interface ResolverLimits {
  maxQueries: number
  /** Wall-clock budget for the whole lookup. */
  timeMs: number
  maxCnames: number
  maxReferrals: number
  /** How deep nested lookups for glueless name servers may go. */
  maxDepth: number
  /** Servers tried per delegation before giving up. */
  serversPerZone: number
}

export const DEFAULT_LIMITS: ResolverLimits = { maxQueries: 75, timeMs: 20_000, maxCnames: 8, maxReferrals: 16, maxDepth: 3, serversPerZone: 3 }

/**
 * An iterative resolver that records every query it makes. One instance per
 * lookup: it carries that lookup's steps and query budget.
 */
export class Resolver {
  readonly steps: TraceStep[] = []
  /** Zones whose name servers came from the shared cache, so the walk skipped the levels above. */
  readonly cachedZones: string[] = []
  queries = 0
  private transport: DnsTransport
  private cache: DelegationCache
  private limits: ResolverLimits
  private deadline: number

  constructor(transport: DnsTransport, cache = new DelegationCache(), limits: Partial<ResolverLimits> = {}) {
    this.transport = transport
    this.cache = cache
    this.limits = { ...DEFAULT_LIMITS, ...limits }
    this.deadline = Date.now() + this.limits.timeMs
  }

  async resolve(name: string, type: string, depth = 0, purpose?: string): Promise<ResolveResult> {
    let qname = normalizeName(name)
    const chain: ResolveResult['chain'] = []
    const seen = new Set<string>()
    for (let hop = 0; hop <= this.limits.maxCnames; hop++) {
      if (seen.has(qname)) return { status: 'error', error: `CNAME loop at ${displayName(qname)}`, chain, answers: [] }
      seen.add(qname)
      const r = await this.walk(qname, type, depth, hop === 0 ? purpose : undefined)
      switch (r.kind) {
        case 'cname':
          chain.push({ name: displayName(qname), target: displayName(r.target), ttl: r.ttl })
          qname = r.target
          continue
        case 'answer':
          return { status: 'ok', chain, answers: r.answers }
        case 'nxdomain':
          return { status: 'nxdomain', chain, answers: [] }
        case 'nodata':
          return { status: 'nodata', chain, answers: [] }
        case 'error':
          return { status: 'error', error: r.error, chain, answers: [] }
      }
    }
    return { status: 'error', error: `More than ${this.limits.maxCnames} CNAME steps`, chain, answers: [] }
  }

  /** Follow referrals from the closest known delegation down to an answer. */
  private async walk(qname: string, type: string, depth: number, purpose?: string): Promise<WalkResult> {
    let deleg = this.cache.closest(qname)
    if (deleg.zone !== '' && !this.cachedZones.includes(deleg.zone)) this.cachedZones.push(deleg.zone)
    for (let i = 0; i < this.limits.maxReferrals; i++) {
      const servers = await this.serversFor(deleg, depth)
      if (servers.length === 0) return { kind: 'error', error: `No usable name server for ${displayName(deleg.zone)}` }

      let next: Delegation | undefined
      const failures: string[] = []
      for (const server of servers.slice(0, this.limits.serversPerZone)) {
        const budget = this.budgetError()
        if (budget) return { kind: 'error', error: budget }

        const base = { server, zone: displayName(deleg.zone), question: { name: displayName(qname), type }, depth, purpose }
        purpose = undefined // only on the first step of a nested lookup
        this.queries++
        let reply: DnsReply
        try {
          reply = await this.transport.query(server.ip, { name: qname || '.', type })
        } catch (e) {
          const error = (e as Error).message
          failures.push(error)
          this.steps.push({ ...base, protocol: 'udp', ms: 0, outcome: 'error', answers: [], error })
          continue
        }
        const step = { ...base, protocol: reply.protocol, ms: reply.ms, rcode: reply.rcode, authoritative: reply.packet.flag_aa }
        const answers = (reply.packet.answers ?? []).filter((a) => a.type !== 'OPT')
        const records = answers.map(toRecord)

        if (reply.rcode === 'NXDOMAIN') {
          this.steps.push({ ...step, outcome: 'nxdomain', answers: records })
          return { kind: 'nxdomain' }
        }
        if (reply.rcode !== 'NOERROR') {
          failures.push(reply.rcode)
          this.steps.push({ ...step, outcome: 'error', answers: records, error: `Server answered ${reply.rcode}` })
          continue
        }

        const own = answers.filter((a) => normalizeName(a.name) === qname)
        const wanted = own.filter((a) => a.type === type)
        if (wanted.length > 0) {
          this.steps.push({ ...step, outcome: 'answer', answers: records })
          return { kind: 'answer', answers: wanted.map(toRecord) }
        }
        const cname = own.find((a) => a.type === 'CNAME')
        if (cname) {
          this.steps.push({ ...step, outcome: 'cname', answers: records })
          return { kind: 'cname', target: normalizeName((cname as { data: string }).data), ttl: (cname as { ttl?: number }).ttl ?? 0 }
        }

        const referral = this.readReferral(reply.packet, deleg.zone, qname)
        if (referral) {
          this.steps.push({
            ...step,
            outcome: 'referral',
            answers: records,
            referral: {
              zone: displayName(referral.zone),
              nameservers: referral.nsNames.map(displayName),
              glue: referral.servers.map((s) => ({ name: displayName(s.name ?? ''), ip: s.ip })),
            },
          })
          next = referral
          break
        }

        const authority = reply.packet.authorities ?? []
        if (reply.packet.flag_aa || authority.some((a) => a.type === 'SOA')) {
          this.steps.push({ ...step, outcome: 'nodata', answers: records })
          return { kind: 'nodata' }
        }
        failures.push('unexpected reply')
        this.steps.push({ ...step, outcome: 'error', answers: records, error: 'No answer and no referral (lame server)' })
      }

      if (!next) return { kind: 'error', error: `No name server for ${displayName(deleg.zone)} answered (${failures.join('; ')})` }
      this.cache.set(next)
      deleg = next
    }
    return { kind: 'error', error: `More than ${this.limits.maxReferrals} referrals` }
  }

  /** A referral hands down a zone strictly below the current one that still covers the name. */
  private readReferral(p: packet.DecodedPacket, zone: string, qname: string): Delegation | undefined {
    const ns = (p.authorities ?? []).filter((a) => a.type === 'NS')
    const child = ns.map((a) => normalizeName(a.name)).find((z) => z !== zone && isUnder(z, zone) && isUnder(qname, z))
    if (child === undefined) return undefined
    const records = ns.filter((a) => normalizeName(a.name) === child)
    const nsNames = [...new Set(records.map((a) => normalizeName((a as { data: string }).data)))]
    // Glue is trusted only for names inside the zone of the server that sent it.
    const servers = (p.additionals ?? [])
      .filter((a) => a.type === 'A' && nsNames.includes(normalizeName(a.name)) && isUnder(normalizeName(a.name), zone))
      .map((a) => ({ name: normalizeName(a.name), ip: (a as { data: string }).data }))
      .filter((s) => isQueryableServer(s.ip))
    const ttl = Math.min(...records.map((r) => (r as { ttl?: number }).ttl ?? 0))
    return { zone: child, nsNames, servers, expires: Date.now() + Math.min(ttl * 1000, MAX_CACHE_TTL_MS) }
  }

  /** Addresses for a delegation, looking up a name server's address when the referral had no glue. */
  private async serversFor(deleg: Delegation, depth: number): Promise<NameServer[]> {
    const usable = deleg.servers.filter((s) => isQueryableServer(s.ip))
    if (usable.length > 0) return usable
    if (depth >= this.limits.maxDepth) return []
    for (const ns of deleg.nsNames.slice(0, this.limits.serversPerZone)) {
      if (this.budgetError()) return []
      const r = await this.resolve(ns, 'A', depth + 1, `Find the address of ${displayName(ns)} (the referral had no glue)`)
      const found = r.answers.filter((a) => a.type === 'A' && isQueryableServer(a.data)).map((a) => ({ ip: a.data, name: ns }))
      if (found.length > 0) {
        deleg.servers = found
        return found
      }
    }
    return []
  }

  private budgetError(): string | undefined {
    if (this.queries >= this.limits.maxQueries) return `Stopped after ${this.limits.maxQueries} queries`
    if (Date.now() > this.deadline) return `Stopped after ${this.limits.timeMs / 1000} s`
    return undefined
  }
}
