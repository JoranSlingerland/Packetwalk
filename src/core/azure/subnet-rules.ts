/**
 * Azure virtual network subnet rules, checked against Microsoft docs.
 * tests/azure-rules.test.ts fails once LAST_CHECKED is more than six months
 * old: recheck the sources below, then move the date.
 */

export const AZURE_RULES_LAST_CHECKED = '2026-12-04'

export const AZURE_RULES_SOURCES = {
  vnetFaq: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq',
  tcpTuning: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-tcpip-performance-tuning',
  vpnDevices: 'https://learn.microsoft.com/en-us/azure/vpn-gateway/vpn-gateway-about-vpn-devices',
  wireServer: 'https://learn.microsoft.com/en-us/azure/virtual-network/what-is-ip-address-168-63-129-16',
  imds: 'https://learn.microsoft.com/en-us/azure/virtual-machines/instance-metadata-service',
} as const

/** "Azure reserves the first four addresses and the last address ... within each subnet." */
export const AZURE_RESERVED_PER_SUBNET = 5n

/** "The smallest supported IPv4 subnet is /29, and the largest is /2." */
export const AZURE_IPV4_MIN_PREFIX = 29
export const AZURE_IPV4_MAX_PREFIX = 2

/** "IPv6 subnets must be exactly /64 in size." */
export const AZURE_IPV6_SUBNET_PREFIX = 64

/** What each reserved address is for, by offset from the network address (-1 = last). */
export const AZURE_RESERVED_ADDRESSES: { offset: number; use: string }[] = [
  { offset: 0, use: 'Network address' },
  { offset: 1, use: 'Default gateway' },
  { offset: 2, use: 'Azure DNS' },
  { offset: 3, use: 'Azure DNS' },
  { offset: -1, use: 'Network broadcast address' },
]

/** Ranges the FAQ says can't be added to a virtual network. */
export const AZURE_VNET_DISALLOWED = [
  { cidr: '224.0.0.0/4', label: 'multicast' },
  { cidr: '255.255.255.255/32', label: 'broadcast' },
  { cidr: '127.0.0.0/8', label: 'loopback' },
  { cidr: '169.254.0.0/16', label: 'link local' },
  { cidr: '168.63.129.16/32', label: 'internal DNS' },
] as const

/** Azure VM default MTU (tcpTuning). */
export const AZURE_DEFAULT_MTU = 1500

/** VPN Gateway MSS clamping, done in both directions (vpnDevices). */
export const AZURE_VPN_MSS_CLAMP = {
  internetIpv4: 1360,
  internetIpv6: 1340,
  expressRoute: 1250,
} as const

/** On-premises advice from tcpTuning: "set TCP MSS clamping to 1,350 bytes and tunnel interface MTU to 1,400". */
export const AZURE_VPN_ONPREM_ADVICE = { mss: 1350, tunnelMtu: 1400 } as const
