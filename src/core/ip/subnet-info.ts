import { bitsOf, formatIp, type IpAddress } from './address'
import { firstAddress, formatCidr, hostMaskOf, lastAddress, maskOf, sizeOf, type Cidr } from './cidr'

export interface SubnetInfo {
  cidr: string
  version: 4 | 6
  network: string
  /** IPv4 only; IPv6 has no broadcast. */
  broadcast?: string
  firstUsable: string
  lastUsable: string
  mask: string
  wildcard: string
  total: bigint
  usable: bigint
}

const ip = (version: 4 | 6, value: bigint) => formatIp({ version, value } satisfies IpAddress)

/**
 * Classic subnet facts. IPv4 /31 counts both addresses usable (RFC 3021) and
 * /32 its single address; IPv6 has no broadcast, so every address is usable.
 */
export function subnetInfo(cidr: Cidr): SubnetInfo {
  const { version, prefix } = cidr
  const first = firstAddress(cidr).value
  const last = lastAddress(cidr).value
  const total = sizeOf(cidr)
  const pointToPoint = version === 6 || prefix >= bitsOf(version) - 1

  return {
    cidr: formatCidr(cidr),
    version,
    network: ip(version, first),
    broadcast: version === 4 && !pointToPoint ? ip(version, last) : undefined,
    firstUsable: ip(version, pointToPoint ? first : first + 1n),
    lastUsable: ip(version, pointToPoint ? last : last - 1n),
    mask: ip(version, maskOf(version, prefix)),
    wildcard: ip(version, hostMaskOf(version, prefix)),
    total,
    usable: pointToPoint ? total : total - 2n,
  }
}
