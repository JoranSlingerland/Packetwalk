import type { BgpHistoryEntry, BgpResult, CallRecord, RpkiStatus } from '../../src/core/online/api'
import { recordedFetch } from '../calls'

/**
 * The prefix announced in BGP that holds an address, its origin AS(es), each
 * AS's holder and the announcement's RPKI validity, from RIPEstat (RIPE NCC's
 * view of the global routing table from its route collectors). Unlike the
 * DB-IP ASN, this is what the internet actually routes right now.
 */

const STAT = 'https://stat.ripe.net/data'
/** An address announced by more origins than this is unusual (anycast, a hijack); the rest are listed without details. */
const MAX_ORIGINS = 4
const RPKI: readonly RpkiStatus[] = ['valid', 'invalid_asn', 'invalid_length', 'unknown']
/** History entries returned; the rest are counted. */
const MAX_HISTORY = 15
const DAY = 86_400_000

/** Wider than networks accept or registries allocate: IPv4 shorter than /8, IPv6 shorter than /16. */
export function tooWide(prefix: string): boolean {
  const length = Number(prefix.split('/')[1])
  return prefix.includes(':') ? length < 16 : length < 8
}

interface Envelope<T> {
  status?: string
  data?: T
}

interface NetworkInfo {
  asns?: string[]
  prefix?: string
}

interface AsOverview {
  holder?: string | null
  /** IANA's block the number is in, e.g. desc "Assigned by RIPE NCC". */
  block?: { desc?: string } | null
}

/** "Assigned by RIPE NCC" -> "RIPE NCC". */
export const registryOf = (o: AsOverview | undefined): string | undefined => /^Assigned by (.+)$/.exec(o?.block?.desc ?? '')?.[1]

interface RoutingStatus {
  visibility?: Record<'v4' | 'v6', { ris_peers_seeing?: number; total_ris_peers?: number } | undefined>
}

interface RoutingHistory {
  by_origin?: { origin?: string; prefixes?: { prefix?: string; timelines?: { starttime?: string; endtime?: string }[] }[] }[]
  query_starttime?: string
  query_endtime?: string
}

interface RpkiValidation {
  status?: string
  validating_roas?: { origin?: string; prefix?: string; max_length?: number; validity?: string }[]
}

async function stat<T>(calls: CallRecord[], call: string, query: Record<string, string>, sent: string, timeoutMs = 10_000): Promise<T> {
  const url = `${STAT}/${call}/data.json?${new URLSearchParams(query).toString()}`
  const body = (await recordedFetch(calls, 'bgp', url, sent, {}, timeoutMs)) as Envelope<T>
  if (body.status !== 'ok' || !body.data) throw new Error(`RIPEstat ${call} answered "${body.status ?? 'nothing'}"`)
  return body.data
}

export function parseNetworkInfo(d: NetworkInfo): { prefix?: string; asns: number[] } {
  const asns = (d.asns ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0)
  return { prefix: d.prefix || undefined, asns: [...new Set(asns)] }
}

export function parseRpki(d: RpkiValidation): Pick<BgpResult['origins'][number], 'rpki' | 'roas'> {
  const status = RPKI.find((s) => s === d.status)
  return {
    rpki: status ?? 'unknown',
    roas: (d.validating_roas ?? []).flatMap((r) =>
      r.origin && r.prefix ? [{ asn: Number(r.origin), prefix: r.prefix, maxLength: r.max_length ?? Number(r.prefix.split('/')[1]) }] : [],
    ),
  }
}

export function parseStatus(d: RoutingStatus, version: 4 | 6): Pick<BgpResult, 'visibility'> {
  const v = d.visibility?.[version === 4 ? 'v4' : 'v6']
  return v?.total_ris_peers ? { visibility: { seeing: v.ris_peers_seeing ?? 0, total: v.total_ris_peers } } : {}
}

/**
 * One entry per origin AS and prefix, spanning all its timelines, most
 * recently seen first. An entry still seen at the end of the history is current.
 */
export function parseHistory(d: RoutingHistory): Pick<BgpResult, 'history' | 'moreHistory' | 'historySince' | 'historyUntil'> {
  const until = d.query_endtime
  const entries: BgpHistoryEntry[] = []
  for (const o of d.by_origin ?? [])
    for (const p of o.prefixes ?? []) {
      const times = (p.timelines ?? []).filter((t) => t.starttime && t.endtime)
      if (!o.origin || !p.prefix || !times.length) continue
      const firstSeen = times.map((t) => t.starttime!).sort()[0]!
      const lastSeen = times
        .map((t) => t.endtime!)
        .sort()
        .at(-1)!
      // Timelines come in blocks of hours to days, so "current" allows a day's slack.
      const current = !!until && Date.parse(lastSeen) >= Date.parse(until) - DAY
      const seenDays = times.reduce((n, t) => n + (Date.parse(t.endtime!) - Date.parse(t.starttime!)) / DAY, 0)
      entries.push({ asn: Number(o.origin), prefix: p.prefix, firstSeen, lastSeen, current, brief: seenDays < 30, wide: tooWide(p.prefix) })
    }
  // Real routes first; leaked aggregates last, so the cap keeps the entries that say something about this address.
  entries.sort((a, b) => Number(a.wide) - Number(b.wide) || Number(b.current) - Number(a.current) || b.lastSeen.localeCompare(a.lastSeen))
  return {
    history: entries.slice(0, MAX_HISTORY),
    moreHistory: Math.max(0, entries.length - MAX_HISTORY),
    ...(d.query_starttime && { historySince: d.query_starttime }),
    ...(until && { historyUntil: until }),
  }
}

/** Visibility of the announced prefix and the address's history; their failure leaves the rest standing. */
async function context(calls: CallRecord[], ip: string, prefix: string | undefined): Promise<Partial<BgpResult>> {
  const version = ip.includes(':') ? 6 : 4
  const [status, history] = await Promise.allSettled([
    prefix ? stat<RoutingStatus>(calls, 'routing-status', { resource: prefix }, prefix).then((d) => parseStatus(d, version)) : Promise.resolve({}),
    twice(() => stat<RoutingHistory>(calls, 'routing-history', { resource: ip }, ip)).then(parseHistory),
  ])
  const failed = [status, history].find((r) => r.status === 'rejected')
  return {
    ...(status.status === 'fulfilled' ? status.value : {}),
    ...(history.status === 'fulfilled' ? history.value : {}),
    ...(failed && { historyError: (failed.reason as Error).message }),
  }
}

/**
 * RIPEstat sometimes stalls on a call that is usually quick (RPKI checks,
 * routing history); the stalled request still fills its cache, so one retry
 * nearly always answers.
 */
async function twice<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask()
  } catch {
    return ask()
  }
}

const rpkiCheck = (calls: CallRecord[], asn: number, prefix: string) =>
  twice(() => stat<RpkiValidation>(calls, 'rpki-validation', { resource: String(asn), prefix }, `AS${asn} ${prefix}`))

/** ip must already be validated and formatted. */
export async function bgpLookup(ip: string, calls: CallRecord[]): Promise<BgpResult> {
  const info = parseNetworkInfo(await stat<NetworkInfo>(calls, 'network-info', { resource: ip }, ip))
  if (!info.prefix || !info.asns.length) return { source: 'RIPEstat', announced: false, origins: [], ...(await context(calls, ip, undefined)) }
  const prefix = info.prefix
  const more = context(calls, ip, prefix)
  const origins = await Promise.all(
    info.asns.slice(0, MAX_ORIGINS).map(async (asn) => {
      const [overview, rpki] = await Promise.all([
        stat<AsOverview>(calls, 'as-overview', { resource: `AS${asn}` }, `AS${asn}`).catch(() => undefined),
        rpkiCheck(calls, asn, prefix).then(parseRpki, (e: Error) => ({
          rpki: 'error' as const,
          roas: [],
          error: e.message,
        })),
      ])
      return { asn, holder: overview?.holder || undefined, ...(registryOf(overview) && { registry: registryOf(overview) }), ...rpki }
    }),
  )
  return { source: 'RIPEstat', announced: true, prefix, origins, moreOrigins: Math.max(0, info.asns.length - MAX_ORIGINS), ...(await more) }
}
