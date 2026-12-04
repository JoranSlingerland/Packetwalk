import { bitsOf, compareIp, formatIp, parseIp, type IpAddress, type IpVersion } from './address'
import { firstAddress, lastAddress, type Cidr } from './cidr'

/** An inclusive address range. Ranges never mix versions. */
export interface IpRange {
  version: IpVersion
  start: bigint
  end: bigint
}

export class RangeParseError extends Error {
  constructor(input: string, reason: string) {
    super(`Invalid range "${input}": ${reason}`)
    this.name = 'RangeParseError'
  }
}

export function cidrToRange(cidr: Cidr): IpRange {
  return { version: cidr.version, start: firstAddress(cidr).value, end: lastAddress(cidr).value }
}

export function rangeSize(range: IpRange): bigint {
  return range.end - range.start + 1n
}

export function formatRange(range: IpRange): string {
  const a = formatIp({ version: range.version, value: range.start })
  const b = formatIp({ version: range.version, value: range.end })
  return range.start === range.end ? a : `${a}-${b}`
}

/** "10.0.0.1-10.0.0.9" or "10.0.0.1 - 10.0.0.9". */
export function parseRange(input: string): IpRange {
  const parts = input.split('-').map((p) => p.trim())
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new RangeParseError(input, 'expected "first-last"')
  let a: IpAddress
  let b: IpAddress
  try {
    a = parseIp(parts[0])
    b = parseIp(parts[1])
  } catch (e) {
    throw new RangeParseError(input, (e as Error).message)
  }
  if (a.version !== b.version) throw new RangeParseError(input, 'mixes IPv4 and IPv6')
  if (compareIp(a, b) > 0) throw new RangeParseError(input, 'first address is after the last')
  return { version: a.version, start: a.value, end: b.value }
}

/** Largest power of two dividing `n`, as a bit count; `bits` for zero. */
function trailingZeros(n: bigint, bits: number): number {
  if (n === 0n) return bits
  let count = 0
  while ((n & 1n) === 0n) {
    n >>= 1n
    count++
  }
  return count
}

/** Exact cover of a range by the fewest CIDR blocks, in address order. */
export function rangeToCidrs(range: IpRange): Cidr[] {
  const bits = bitsOf(range.version)
  const out: Cidr[] = []
  let start = range.start
  while (start <= range.end) {
    // The block may be no bigger than the alignment of `start` allows...
    let hostBits = trailingZeros(start, bits)
    // ...nor run past the end of the range.
    while (hostBits > 0 && start + (1n << BigInt(hostBits)) - 1n > range.end) hostBits--
    out.push({ version: range.version, network: start, prefix: bits - hostBits })
    start += 1n << BigInt(hostBits)
  }
  return out
}

/** Sort and merge overlapping or adjacent ranges. IPv4 sorts before IPv6. */
export function mergeRanges(ranges: readonly IpRange[]): IpRange[] {
  const sorted = [...ranges].sort((a, b) =>
    a.version !== b.version ? a.version - b.version : a.start < b.start ? -1 : a.start > b.start ? 1 : 0,
  )
  const out: IpRange[] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && last.version === r.version && r.start <= last.end + 1n) {
      if (r.end > last.end) last.end = r.end
    } else {
      out.push({ ...r })
    }
  }
  return out
}

/** The fewest CIDRs covering exactly the same addresses. */
export function summarize(cidrs: readonly Cidr[]): Cidr[] {
  return mergeRanges(cidrs.map(cidrToRange)).flatMap(rangeToCidrs)
}

/** Addresses in `from` that are not in `remove`, as ranges. */
export function subtractRanges(from: readonly IpRange[], remove: readonly IpRange[]): IpRange[] {
  const holes = mergeRanges(remove)
  const out: IpRange[] = []
  for (const base of mergeRanges(from)) {
    let cursor = base.start
    for (const h of holes) {
      if (h.version !== base.version || h.end < cursor || h.start > base.end) continue
      if (h.start > cursor) out.push({ version: base.version, start: cursor, end: h.start - 1n })
      cursor = h.end + 1n
      if (cursor > base.end) break
    }
    if (cursor <= base.end) out.push({ version: base.version, start: cursor, end: base.end })
  }
  return out
}

/** Free space: what is left of `from` after taking out `remove`, as CIDRs. */
export function subtract(from: readonly Cidr[], remove: readonly Cidr[]): Cidr[] {
  return subtractRanges(from.map(cidrToRange), remove.map(cidrToRange)).flatMap(rangeToCidrs)
}
