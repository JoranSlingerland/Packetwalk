import { formatIp } from '../ip/address'
import { firstAddress, lastAddress, overlaps, parseCidr, sizeOf, type Cidr } from '../ip/cidr'
import {
  AZURE_IPV4_MAX_PREFIX,
  AZURE_IPV4_MIN_PREFIX,
  AZURE_IPV6_SUBNET_PREFIX,
  AZURE_RESERVED_ADDRESSES,
  AZURE_RESERVED_PER_SUBNET,
  AZURE_VNET_DISALLOWED,
} from './subnet-rules'

export interface AzureSubnetInfo {
  /** Why this prefix can't be an Azure subnet, if it can't. */
  problems: string[]
  usable?: bigint
  firstUsable?: string
  lastUsable?: string
  reserved: { address: string; use: string }[]
}

/** How Azure would treat this prefix as a subnet. */
export function azureSubnetInfo(cidr: Cidr): AzureSubnetInfo {
  const problems: string[] = []
  if (cidr.version === 4) {
    if (cidr.prefix > AZURE_IPV4_MIN_PREFIX) problems.push(`Smaller than the Azure minimum of /${AZURE_IPV4_MIN_PREFIX}`)
    if (cidr.prefix < AZURE_IPV4_MAX_PREFIX) problems.push(`Larger than the Azure maximum of /${AZURE_IPV4_MAX_PREFIX}`)
    for (const d of AZURE_VNET_DISALLOWED) {
      if (overlaps(cidr, parseCidr(d.cidr))) problems.push(`Overlaps ${d.cidr} (${d.label}), which Azure does not allow in a VNet`)
    }
  } else if (cidr.prefix !== AZURE_IPV6_SUBNET_PREFIX) {
    problems.push(`Azure IPv6 subnets must be exactly /${AZURE_IPV6_SUBNET_PREFIX}`)
  }

  const first = firstAddress(cidr).value
  const last = lastAddress(cidr).value
  const at = (offset: number) => formatIp({ version: cidr.version, value: offset < 0 ? last : first + BigInt(offset) })

  // The FAQ spells out the reserved addresses for IPv4 only; for IPv6 we check the size rule alone.
  if (problems.length > 0 || cidr.version === 6 || sizeOf(cidr) <= AZURE_RESERVED_PER_SUBNET) return { problems, reserved: [] }

  return {
    problems,
    usable: sizeOf(cidr) - AZURE_RESERVED_PER_SUBNET,
    firstUsable: at(4),
    lastUsable: formatIp({ version: cidr.version, value: last - 1n }),
    reserved: AZURE_RESERVED_ADDRESSES.map((r) => ({ address: at(r.offset), use: r.use })),
  }
}
