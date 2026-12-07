import type { BgpResult, CallRecord, RpkiStatus } from '../../src/core/online/api'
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

/**
 * RIPEstat's RPKI check is usually quick but sometimes stalls for many seconds;
 * the stalled request still fills its cache, so one retry nearly always answers.
 */
async function rpkiCheck(calls: CallRecord[], asn: number, prefix: string): Promise<RpkiValidation> {
  const ask = () => stat<RpkiValidation>(calls, 'rpki-validation', { resource: String(asn), prefix }, `AS${asn} ${prefix}`)
  try {
    return await ask()
  } catch {
    return ask()
  }
}

/** ip must already be validated and formatted. */
export async function bgpLookup(ip: string, calls: CallRecord[]): Promise<BgpResult> {
  const info = parseNetworkInfo(await stat<NetworkInfo>(calls, 'network-info', { resource: ip }, ip))
  if (!info.prefix || !info.asns.length) return { source: 'RIPEstat', announced: false, origins: [] }
  const prefix = info.prefix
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
      return { asn, holder: overview?.holder || undefined, ...rpki }
    }),
  )
  return { source: 'RIPEstat', announced: true, prefix, origins, moreOrigins: Math.max(0, info.asns.length - MAX_ORIGINS) }
}
