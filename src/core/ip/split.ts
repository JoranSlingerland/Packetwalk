import { bitsOf } from './address'
import { sizeOf, type Cidr } from './cidr'
import { subtract } from './range'
import { AZURE_RESERVED_PER_SUBNET, AZURE_IPV4_MIN_PREFIX } from '../azure/subnet-rules'

export class SplitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SplitError'
  }
}

export interface SplitResult {
  newPrefix: number
  /** How many subnets the split makes in total. */
  total: bigint
  /** The first subnets, up to the limit asked for. */
  subnets: Cidr[]
}

/** Split into subnets of one size. `limit` caps how many are listed, not how many exist. */
export function splitByPrefix(cidr: Cidr, newPrefix: number, limit = 1024): SplitResult {
  const bits = bitsOf(cidr.version)
  if (!Number.isInteger(newPrefix) || newPrefix < cidr.prefix || newPrefix > bits) {
    throw new SplitError(`New prefix must be between /${cidr.prefix} and /${bits}`)
  }
  const total = 1n << BigInt(newPrefix - cidr.prefix)
  const step = 1n << BigInt(bits - newPrefix)
  const count = total < BigInt(limit) ? Number(total) : limit
  const subnets = Array.from({ length: count }, (_, i) => ({
    version: cidr.version,
    network: cidr.network + BigInt(i) * step,
    prefix: newPrefix,
  }))
  return { newPrefix, total, subnets }
}

/** Split into at least `count` equal subnets (rounded up to a power of two). */
export function splitIntoCount(cidr: Cidr, count: number, limit = 1024): SplitResult {
  if (!Number.isInteger(count) || count < 1) throw new SplitError('Count must be a whole number of at least 1')
  const extraBits = Math.ceil(Math.log2(count))
  return splitByPrefix(cidr, cidr.prefix + extraBits, limit)
}

export type ReservationMode = 'classic' | 'azure'

/** Usable hosts in a subnet of this size. */
export function usableHosts(version: 4 | 6, prefix: number, mode: ReservationMode): bigint {
  const size = 1n << BigInt(bitsOf(version) - prefix)
  if (mode === 'azure') {
    if (version === 4 && prefix > AZURE_IPV4_MIN_PREFIX) return 0n
    return size - AZURE_RESERVED_PER_SUBNET
  }
  if (version === 6 || prefix >= 31) return size // RFC 3021 /31, single-host /32
  return size - 2n
}

/** Smallest subnet (longest prefix) that fits `hosts`, or undefined if none does. */
export function prefixForHosts(version: 4 | 6, hosts: bigint, mode: ReservationMode): number | undefined {
  for (let prefix = bitsOf(version); prefix >= 0; prefix--) {
    if (usableHosts(version, prefix, mode) >= hosts) return prefix
  }
  return undefined
}

export interface VlsmRequest {
  name: string
  hosts: bigint
}

export interface VlsmAllocation extends VlsmRequest {
  subnet: Cidr
  usable: bigint
}

export interface VlsmResult {
  allocations: VlsmAllocation[]
  /** Requests that did not fit, in the order they were tried. */
  unplaced: (VlsmRequest & { reason: string })[]
  /** Space left over in the parent, as CIDRs. */
  free: Cidr[]
}

/**
 * Variable-length subnetting: biggest request first, each placed at the
 * lowest free address aligned to its size. Placing largest first keeps
 * every block aligned without gaps between them.
 */
export function vlsm(parent: Cidr, requests: readonly VlsmRequest[], mode: ReservationMode = 'classic'): VlsmResult {
  if (mode === 'azure' && parent.version === 6) {
    throw new SplitError('Azure IPv6 subnets are always /64; use an equal split to /64 instead')
  }

  const sized = requests.map((r, order) => ({ ...r, order, prefix: prefixForHosts(parent.version, r.hosts, mode) }))
  // Largest first; ties keep the order they were given in.
  sized.sort((a, b) => (a.prefix ?? -1) - (b.prefix ?? -1) || a.order - b.order)

  const allocations: VlsmAllocation[] = []
  const unplaced: VlsmResult['unplaced'] = []
  const parentEnd = parent.network + sizeOf(parent)
  let cursor = parent.network

  for (const r of sized) {
    const { name, hosts } = r
    if (r.prefix === undefined) {
      unplaced.push({ name, hosts, reason: 'more hosts than any subnet can hold' })
      continue
    }
    if (r.prefix < parent.prefix) {
      unplaced.push({ name, hosts, reason: `needs a /${r.prefix}, bigger than the parent /${parent.prefix}` })
      continue
    }
    const size = 1n << BigInt(bitsOf(parent.version) - r.prefix)
    const start = ((cursor + size - 1n) / size) * size // align up
    if (start + size > parentEnd) {
      unplaced.push({ name, hosts, reason: `no room left for a /${r.prefix}` })
      continue
    }
    const subnet: Cidr = { version: parent.version, network: start, prefix: r.prefix }
    allocations.push({ name, hosts, subnet, usable: usableHosts(parent.version, r.prefix, mode) })
    cursor = start + size
  }

  allocations.sort((a, b) => (a.subnet.network < b.subnet.network ? -1 : 1))
  return {
    allocations,
    unplaced,
    free: subtract(
      [parent],
      allocations.map((a) => a.subnet),
    ),
  }
}
