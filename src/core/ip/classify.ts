import { isIpv4Mapped, type IpAddress } from './address'
import { containsIp, parseCidr, type Cidr } from './cidr'
import { AZURE_RULES_SOURCES, AZURE_VNET_DISALLOWED } from '../azure/subnet-rules'

export type IpCategory = 'private' | 'shared' | 'loopback' | 'link-local' | 'documentation' | 'multicast' | 'reserved' | 'special' | 'azure' | 'public'

export interface SpecialRange {
  cidr: Cidr
  cidrText: string
  name: string
  category: IpCategory
  /** RFC or doc the range comes from. */
  reference: string
  note?: string
}

const rfc = (n: number) => `RFC ${n}`

// IANA special-purpose registries (IPv4 and IPv6), plus the Azure platform addresses.
const TABLE: [string, string, IpCategory, string, string?][] = [
  // IPv4
  ['0.0.0.0/8', '"This network"', 'reserved', rfc(791)],
  ['10.0.0.0/8', 'Private network', 'private', rfc(1918)],
  ['100.64.0.0/10', 'Shared address space (CGNAT)', 'shared', rfc(6598)],
  ['127.0.0.0/8', 'Loopback', 'loopback', rfc(1122)],
  ['169.254.0.0/16', 'Link-local', 'link-local', rfc(3927)],
  ['172.16.0.0/12', 'Private network', 'private', rfc(1918)],
  ['192.0.0.0/24', 'IETF protocol assignments', 'special', rfc(6890)],
  ['192.0.2.0/24', 'Documentation (TEST-NET-1)', 'documentation', rfc(5737)],
  ['192.88.99.0/24', '6to4 relay anycast (deprecated)', 'reserved', rfc(7526)],
  ['192.168.0.0/16', 'Private network', 'private', rfc(1918)],
  ['198.18.0.0/15', 'Benchmarking', 'special', rfc(2544)],
  ['198.51.100.0/24', 'Documentation (TEST-NET-2)', 'documentation', rfc(5737)],
  ['203.0.113.0/24', 'Documentation (TEST-NET-3)', 'documentation', rfc(5737)],
  ['224.0.0.0/4', 'Multicast', 'multicast', rfc(5771)],
  ['240.0.0.0/4', 'Reserved for future use', 'reserved', rfc(1112)],
  ['255.255.255.255/32', 'Limited broadcast', 'reserved', rfc(919)],
  // IPv6
  ['::/128', 'Unspecified address', 'reserved', rfc(4291)],
  ['::1/128', 'Loopback', 'loopback', rfc(4291)],
  ['::ffff:0:0/96', 'IPv4-mapped address', 'special', rfc(4291)],
  ['64:ff9b::/96', 'NAT64 well-known prefix', 'special', rfc(6052)],
  ['64:ff9b:1::/48', 'NAT64 local-use prefix', 'special', rfc(8215)],
  ['100::/64', 'Discard prefix', 'special', rfc(6666)],
  ['2001::/32', 'Teredo', 'special', rfc(4380)],
  ['2001:db8::/32', 'Documentation', 'documentation', rfc(3849)],
  ['2002::/16', '6to4', 'special', rfc(3056)],
  ['3fff::/20', 'Documentation', 'documentation', rfc(9637)],
  ['fc00::/7', 'Unique local address (ULA)', 'private', rfc(4193)],
  ['fe80::/10', 'Link-local', 'link-local', rfc(4291)],
  ['ff00::/8', 'Multicast', 'multicast', rfc(4291)],
  // Azure
  [
    '168.63.129.16/32',
    'Azure platform (WireServer)',
    'azure',
    AZURE_RULES_SOURCES.wireServer,
    'Virtual public IP for Azure platform resources: DNS, DHCP, load balancer health probes, VM agent.',
  ],
  [
    '169.254.169.254/32',
    'Azure Instance Metadata Service (IMDS)',
    'azure',
    AZURE_RULES_SOURCES.imds,
    'Non-routable REST endpoint for VM metadata, queried from inside the VM with header "Metadata: true".',
  ],
]

export const SPECIAL_RANGES: SpecialRange[] = TABLE.map(([cidrText, name, category, reference, note]) => ({
  cidr: parseCidr(cidrText),
  cidrText,
  name,
  category,
  reference,
  note,
}))

const AZURE_DISALLOWED = AZURE_VNET_DISALLOWED.map((d) => ({ ...d, parsed: parseCidr(d.cidr) }))

export interface IpClassification {
  /** Every special range containing the address, most specific first. */
  matches: SpecialRange[]
  /** The most specific category; 'public' when nothing special matches. */
  category: IpCategory
  /** Ranges Azure won't accept in a VNet address space that contain this address. */
  azureDisallowed: { cidr: string; label: string }[]
  /** For an IPv4-mapped IPv6 address, the IPv4 address inside it. */
  embeddedIpv4?: IpAddress
}

export function classifyIp(addr: IpAddress): IpClassification {
  const matches = SPECIAL_RANGES.filter((r) => containsIp(r.cidr, addr)).sort((a, b) => b.cidr.prefix - a.cidr.prefix)
  const azureDisallowed = AZURE_DISALLOWED.filter((d) => containsIp(d.parsed, addr)).map(({ cidr, label }) => ({ cidr, label }))
  return {
    matches,
    category: matches[0]?.category ?? 'public',
    azureDisallowed,
    embeddedIpv4: isIpv4Mapped(addr) ? { version: 4, value: addr.value & 0xffffffffn } : undefined,
  }
}
