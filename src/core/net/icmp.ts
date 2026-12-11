/**
 * Common ICMP and ICMPv6 message types, with the codes worth knowing.
 * From RFC 792, 1122, 1812 (ICMP), RFC 4443 (ICMPv6), RFC 4861 (neighbor
 * discovery) and RFC 2710 / 3810 (multicast listener discovery).
 */

export interface IcmpType {
  type: number
  name: string
  codes?: { code: number; name: string }[]
  /** Why it matters in practice, e.g. for filtering. */
  note?: string
  reference: string
}

export const ICMP_TYPES: IcmpType[] = [
  { type: 0, name: 'Echo reply', note: 'The answer to ping', reference: 'RFC 792' },
  {
    type: 3,
    name: 'Destination unreachable',
    codes: [
      { code: 0, name: 'Network unreachable' },
      { code: 1, name: 'Host unreachable' },
      { code: 2, name: 'Protocol unreachable' },
      { code: 3, name: 'Port unreachable' },
      { code: 4, name: 'Fragmentation needed and DF set' },
      { code: 13, name: 'Communication administratively prohibited' },
    ],
    note: 'Code 4 carries the next-hop MTU for path MTU discovery: filtering it makes large packets vanish while small ones (handshakes, pings) still work',
    reference: 'RFC 792, RFC 1812',
  },
  { type: 5, name: 'Redirect', note: 'A router pointing to a better next hop on the same link; most hosts and firewalls ignore it', reference: 'RFC 792' },
  { type: 8, name: 'Echo request', note: 'ping', reference: 'RFC 792' },
  {
    type: 11,
    name: 'Time exceeded',
    codes: [
      { code: 0, name: 'TTL exceeded in transit' },
      { code: 1, name: 'Fragment reassembly time exceeded' },
    ],
    note: 'Code 0 is what traceroute reads at each hop',
    reference: 'RFC 792',
  },
  { type: 12, name: 'Parameter problem', reference: 'RFC 792' },
]

export const ICMPV6_TYPES: IcmpType[] = [
  {
    type: 1,
    name: 'Destination unreachable',
    codes: [
      { code: 0, name: 'No route to destination' },
      { code: 1, name: 'Communication administratively prohibited' },
      { code: 3, name: 'Address unreachable' },
      { code: 4, name: 'Port unreachable' },
    ],
    reference: 'RFC 4443',
  },
  {
    type: 2,
    name: 'Packet too big',
    note: 'Routers never fragment IPv6, so path MTU discovery depends on this message: never filter it',
    reference: 'RFC 4443',
  },
  {
    type: 3,
    name: 'Time exceeded',
    codes: [{ code: 0, name: 'Hop limit exceeded in transit' }],
    note: 'What traceroute reads at each hop',
    reference: 'RFC 4443',
  },
  { type: 4, name: 'Parameter problem', reference: 'RFC 4443' },
  { type: 128, name: 'Echo request', note: 'ping', reference: 'RFC 4443' },
  { type: 129, name: 'Echo reply', reference: 'RFC 4443' },
  { type: 130, name: 'Multicast listener query', reference: 'RFC 2710' },
  { type: 131, name: 'Multicast listener report', reference: 'RFC 2710' },
  { type: 132, name: 'Multicast listener done', reference: 'RFC 2710' },
  { type: 133, name: 'Router solicitation', note: 'Neighbor discovery: needed on the link for IPv6 to work at all', reference: 'RFC 4861' },
  { type: 134, name: 'Router advertisement', note: 'Neighbor discovery: carries the prefix and default router', reference: 'RFC 4861' },
  { type: 135, name: 'Neighbor solicitation', note: "Neighbor discovery: IPv6's ARP", reference: 'RFC 4861' },
  { type: 136, name: 'Neighbor advertisement', note: 'Neighbor discovery: the answer to a solicitation', reference: 'RFC 4861' },
  { type: 137, name: 'Redirect', reference: 'RFC 4861' },
  { type: 143, name: 'Multicast listener report (v2)', reference: 'RFC 3810' },
]
