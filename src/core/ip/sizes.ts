import { AZURE_IPV4_MAX_PREFIX, AZURE_IPV4_MIN_PREFIX, AZURE_RESERVED_PER_SUBNET } from '../azure/subnet-rules'
import { subnetInfo } from './subnet-info'

export interface Ipv4Size {
  prefix: number
  mask: string
  wildcard: string
  addresses: bigint
  /** Classic count: less network and broadcast; /31 has 2 (RFC 3021), /32 has 1. */
  usable: bigint
  /** In an Azure subnet: less Azure's 5 reserved; undefined where Azure doesn't allow the size. */
  azureUsable?: bigint
}

/** One row per IPv4 prefix length, from `from` to `to`. */
export function ipv4Sizes(from = 8, to = 32): Ipv4Size[] {
  const rows: Ipv4Size[] = []
  for (let prefix = from; prefix <= to; prefix++) {
    const info = subnetInfo({ version: 4, network: 0n, prefix })
    const azure = prefix >= AZURE_IPV4_MAX_PREFIX && prefix <= AZURE_IPV4_MIN_PREFIX
    rows.push({
      prefix,
      mask: info.mask,
      wildcard: info.wildcard,
      addresses: info.total,
      usable: info.usable,
      ...(azure && { azureUsable: info.total - AZURE_RESERVED_PER_SUBNET }),
    })
  }
  return rows
}

/** IPv6 prefix lengths you meet in practice, with what they're for. */
export const IPV6_PREFIXES: { prefix: number; use: string; reference?: string }[] = [
  { prefix: 32, use: 'A typical allocation to an ISP or other local internet registry' },
  { prefix: 48, use: 'One site: room for 65,536 subnets', reference: 'RFC 6177' },
  { prefix: 56, use: 'A small site or a home: 256 subnets', reference: 'RFC 6177' },
  { prefix: 64, use: 'One subnet. SLAAC needs exactly /64, and so does an Azure subnet' },
  { prefix: 127, use: 'A point-to-point link between two routers', reference: 'RFC 6164' },
  { prefix: 128, use: 'One address, e.g. a loopback or a host route' },
]

/** How many /64 subnets fit in a prefix (shorter than or equal to /64). */
export const subnets64 = (prefix: number): bigint => (prefix <= 64 ? 1n << BigInt(64 - prefix) : 0n)
