import { ICMP, ICMPV6 } from './icmp'
import { IPV4, IPV6, SIX_IN_FOUR } from './ip'
import { OSPF, VRRP } from './routing'
import { SCTP, TCP, UDP } from './transport'
import { AH, ESP, GRE } from './tunnels'
import type { Walkthrough } from './types'

export * from './types'
export { HEADERS, headerById } from './headers'
export { ENCAPSULATION, OSI_LAYERS, type EncapStep, type OsiLayer } from './osi'

/** IPv4 and IPv6 first, then the protocols they carry by protocol number. */
export const WALKTHROUGHS: Walkthrough[] = [IPV4, IPV6, ICMP, TCP, UDP, SIX_IN_FOUR, GRE, ESP, AH, ICMPV6, OSPF, VRRP, SCTP]

export const walkthroughById = (id: string) => WALKTHROUGHS.find((w) => w.id === id)
