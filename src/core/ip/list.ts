import { formatIp } from './address'
import { compareCidr, formatCidr, parseCidrDetailed, type Cidr } from './cidr'
import { cidrToRange, parseRange, rangeToCidrs, type IpRange } from './range'

export type ListEntryKind = 'ip' | 'cidr' | 'range'

export interface ListEntry {
  /** The token as found in the input. */
  text: string
  kind: ListEntryKind
  /** The CIDRs the entry covers (a range may need several). */
  cidrs: Cidr[]
  range: IpRange
  /** A CIDR written with host bits set, e.g. 10.0.0.5/24. */
  hostBitsSet: boolean
}

export interface ParsedList {
  entries: ListEntry[]
  /** Tokens that look like addresses but don't parse. */
  invalid: { text: string; reason: string }[]
  /** Plain words between the addresses, ignored. */
  ignored: string[]
}

const looksLikeAddress = (t: string) => /\d\.\d|:[0-9a-f]*:|^[0-9a-f]*::/i.test(t)

/**
 * Pull addresses, prefixes and ranges out of messy text: lists separated by
 * newlines, commas, semicolons or spaces, quoted CSV cells, JSON arrays,
 * firewall exports. "a - b" with spaces is read as a range.
 */
export function parseIpList(text: string): ParsedList {
  const tokens = text
    .replace(/\s+-\s+/g, '-') // "10.0.0.1 - 10.0.0.9" -> one token
    .split(/[\s,;|"'`()[\]{}<>]+/)
    .filter(Boolean)

  const entries: ListEntry[] = []
  const invalid: ParsedList['invalid'] = []
  const ignored: string[] = []

  for (const raw of tokens) {
    const t = raw.replace(/\.+$/, '') // a sentence's closing dot
    try {
      if (t.includes('-') && looksLikeAddress(t)) {
        const range = parseRange(t)
        entries.push({ text: raw, kind: 'range', cidrs: rangeToCidrs(range), range, hostBitsSet: false })
      } else if (looksLikeAddress(t) || /^[0-9a-f:]+\/\d+$/i.test(t)) {
        const { cidr, hostBitsSet } = parseCidrDetailed(t)
        entries.push({ text: raw, kind: t.includes('/') ? 'cidr' : 'ip', cidrs: [cidr], range: cidrToRange(cidr), hostBitsSet })
      } else if (/[a-z0-9]/i.test(raw)) {
        ignored.push(raw) // punctuation on its own is not worth reporting
      }
    } catch (e) {
      invalid.push({ text: raw, reason: (e as Error).message })
    }
  }
  return { entries, invalid, ignored }
}

/** Every CIDR in the list, sorted, exact duplicates removed. */
export function uniqueSortedCidrs(entries: readonly ListEntry[]): Cidr[] {
  const all = entries.flatMap((e) => e.cidrs).sort(compareCidr)
  return all.filter((c, i) => i === 0 || compareCidr(c, all[i - 1]!) !== 0)
}

/** CIDR text, or the bare address for a single host when `bareHosts` is set. */
export function formatListCidr(cidr: Cidr, bareHosts: boolean): string {
  const hostPrefix = cidr.version === 4 ? 32 : 128
  return bareHosts && cidr.prefix === hostPrefix ? formatIp({ version: cidr.version, value: cidr.network }) : formatCidr(cidr)
}
