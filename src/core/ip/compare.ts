/**
 * Compare two prefix lists. Two answers: by address (what only one side
 * covers, what both cover) and by entry (which written prefixes are new,
 * gone or reshaped). The two differ when a list is written differently but
 * covers the same addresses, e.g. one /23 against two /24s.
 */
import { cidrEquals, compareCidr, formatCidr, sizeOf, type Cidr } from './cidr'
import { subtract, summarize } from './range'

/** How much of an entry the other list still covers. */
export type Coverage = 'none' | 'part' | 'all'

export interface EntryChange {
  cidr: Cidr
  /** none: really gone (or new); part: narrowed (or widened); all: only written differently on the other side. */
  coverage: Coverage
}

export interface ListComparison {
  /** Addresses only list A covers, as the fewest prefixes. */
  onlyA: Cidr[]
  /** Addresses only list B covers. */
  onlyB: Cidr[]
  /** Addresses both cover. */
  both: Cidr[]
  /** Entries written identically in both lists. */
  unchanged: Cidr[]
  /** A's entries that B doesn't have as written. */
  removed: EntryChange[]
  /** B's entries that A doesn't have as written. */
  added: EntryChange[]
  /** True when both lists cover exactly the same addresses. */
  sameAddresses: boolean
}

const dedupe = (list: readonly Cidr[]) => {
  const sorted = [...list].sort(compareCidr)
  return sorted.filter((c, i) => i === 0 || !cidrEquals(c, sorted[i - 1]!))
}

/** Addresses both lists cover. */
export function intersect(a: readonly Cidr[], b: readonly Cidr[]): Cidr[] {
  return subtract(a, subtract(a, b))
}

function coverage(cidr: Cidr, other: readonly Cidr[]): Coverage {
  const left = subtract([cidr], other)
  if (!left.length) return 'all'
  const leftSize = left.reduce((n, c) => n + sizeOf(c), 0n)
  return leftSize === sizeOf(cidr) ? 'none' : 'part'
}

export function compareLists(a: readonly Cidr[], b: readonly Cidr[]): ListComparison {
  const listA = dedupe(a)
  const listB = dedupe(b)
  const inB = new Set(listB.map(formatCidr))
  const inA = new Set(listA.map(formatCidr))
  const onlyA = subtract(listA, listB)
  const onlyB = subtract(listB, listA)
  return {
    onlyA,
    onlyB,
    both: summarize(intersect(listA, listB)),
    unchanged: listA.filter((c) => inB.has(formatCidr(c))),
    removed: listA.filter((c) => !inB.has(formatCidr(c))).map((cidr) => ({ cidr, coverage: coverage(cidr, listB) })),
    added: listB.filter((c) => !inA.has(formatCidr(c))).map((cidr) => ({ cidr, coverage: coverage(cidr, listA) })),
    sameAddresses: !onlyA.length && !onlyB.length,
  }
}

/** The number of addresses a list covers (overlaps counted once). */
export function addressCount(list: readonly Cidr[]): bigint {
  return summarize(list).reduce((n, c) => n + sizeOf(c), 0n)
}
