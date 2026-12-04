import { cidrEquals, compareCidr, containsCidr, containsIp, type Cidr } from '../ip/cidr'
import type { IpAddress } from '../ip/address'

export interface LabeledCidr {
  label: string
  cidr: Cidr
}

export type OverlapRelation = 'duplicate' | 'contains'

export interface OverlapPair {
  /** The wider prefix (or the first, for duplicates). */
  outer: LabeledCidr
  inner: LabeledCidr
  relation: OverlapRelation
}

/**
 * Every pair of prefixes that overlap. Two CIDRs either nest or don't touch,
 * so an overlap is always one containing the other (or both the same).
 * Sorted by address, each prefix is compared only with the open ones before it.
 */
export function findOverlaps(items: readonly LabeledCidr[]): OverlapPair[] {
  const sorted = [...items].sort((a, b) => compareCidr(a.cidr, b.cidr))
  const pairs: OverlapPair[] = []
  const open: LabeledCidr[] = [] // prefixes that may still contain later ones

  for (const item of sorted) {
    // Drop open prefixes that end before this one starts.
    for (let i = open.length - 1; i >= 0; i--) {
      if (!containsCidr(open[i]!.cidr, item.cidr)) open.splice(i, 1)
    }
    for (const o of open) {
      pairs.push({ outer: o, inner: item, relation: cidrEquals(o.cidr, item.cidr) ? 'duplicate' : 'contains' })
    }
    open.push(item)
  }
  return pairs
}

/** The entries containing an address, most specific first. */
export function containing(items: readonly LabeledCidr[], addr: IpAddress): LabeledCidr[] {
  return items.filter((i) => containsIp(i.cidr, addr)).sort((a, b) => b.cidr.prefix - a.cidr.prefix)
}

/** The entries overlapping a prefix: those inside it, those around it, and exact matches. */
export interface OverlapMatch {
  item: LabeledCidr
  /** How the listed item relates to the prefix asked about. */
  relation: 'equal' | 'inside' | 'contains'
}

export function overlapping(items: readonly LabeledCidr[], cidr: Cidr): OverlapMatch[] {
  return items.flatMap((item): OverlapMatch[] => {
    if (cidrEquals(item.cidr, cidr)) return [{ item, relation: 'equal' }]
    if (containsCidr(cidr, item.cidr)) return [{ item, relation: 'inside' }]
    if (containsCidr(item.cidr, cidr)) return [{ item, relation: 'contains' }]
    return []
  })
}
