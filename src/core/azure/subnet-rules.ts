/**
 * Azure virtual network subnet rules, checked against Microsoft docs.
 * tests/azure-rules.test.ts fails once LAST_CHECKED is more than six months
 * old: recheck the sources below, then move the date.
 */

export const AZURE_RULES_LAST_CHECKED = '2026-12-05'

export const AZURE_RULES_SOURCES = {
  vnetFaq: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq',
  tcpTuning: 'https://learn.microsoft.com/en-us/azure/virtual-network/virtual-network-tcpip-performance-tuning',
  vpnDevices: 'https://learn.microsoft.com/en-us/azure/vpn-gateway/vpn-gateway-about-vpn-devices',
  wireServer: 'https://learn.microsoft.com/en-us/azure/virtual-network/what-is-ip-address-168-63-129-16',
  imds: 'https://learn.microsoft.com/en-us/azure/virtual-machines/instance-metadata-service',
  vpnGatewaySettings: 'https://learn.microsoft.com/en-us/azure/vpn-gateway/vpn-gateway-about-vpn-gateway-settings',
  expressRouteGateways: 'https://learn.microsoft.com/en-us/azure/expressroute/expressroute-about-virtual-network-gateways',
  firewallFaq: 'https://learn.microsoft.com/en-us/azure/firewall/firewall-faq',
  firewallManagementNic: 'https://learn.microsoft.com/en-us/azure/firewall/management-nic',
  bastionSettings: 'https://learn.microsoft.com/en-us/azure/bastion/configuration-settings',
  routeServerQuickstart: 'https://learn.microsoft.com/en-us/azure/route-server/quickstart-create-route-server-portal',
  appGatewayInfrastructure: 'https://learn.microsoft.com/en-us/azure/application-gateway/configuration-infrastructure',
  dnsPrivateResolver: 'https://learn.microsoft.com/en-us/azure/dns/dns-private-resolver-overview',
  aksIpPlanning: 'https://learn.microsoft.com/en-us/azure/aks/concepts-network-ip-address-planning',
  aksOverlay: 'https://learn.microsoft.com/en-us/azure/aks/azure-cni-overlay',
  aksDynamicIp: 'https://learn.microsoft.com/en-us/azure/aks/configure-azure-cni-dynamic-ip-allocation',
  aksKubenet: 'https://learn.microsoft.com/en-us/azure/aks/configure-kubenet',
  appServiceVnet: 'https://learn.microsoft.com/en-us/azure/app-service/overview-vnet-integration',
  containerAppsVnet: 'https://learn.microsoft.com/en-us/azure/container-apps/custom-virtual-networks',
  sqlMiSubnet: 'https://learn.microsoft.com/en-us/azure/azure-sql/managed-instance/vnet-subnet-determine-size',
  postgresFlexNetworking: 'https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-private',
  privateEndpointDns: 'https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-dns',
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

export type SubnetPurposeId =
  'workload' | 'gateway' | 'firewall' | 'firewall-management' | 'bastion' | 'route-server' | 'app-gateway' | 'dns-inbound' | 'dns-outbound'

export interface SubnetPurpose {
  id: SubnetPurposeId
  label: string
  /** The subnet must have exactly this name. */
  requiredName?: string
  /** A suggested name when the name is free. */
  defaultName: string
  /** Hard limit: subnets smaller than this (a longer prefix) don't work. */
  minPrefix: number
  /** Hard limit on the large side, e.g. /24 for DNS resolver endpoints. */
  maxPrefix?: number
  /** Microsoft's recommended size; smaller works but is warned about. */
  recommendedPrefix?: number
  /** Why the recommendation, shown when a subnet is smaller. */
  recommendedWhy?: string
  /** Rules worth knowing when you place it, in Microsoft's terms. */
  notes: string[]
  source: string
}

/** Subnets Azure services need, checked against the sources listed with each. */
export const SUBNET_PURPOSES: SubnetPurpose[] = [
  {
    id: 'workload',
    label: 'Workload',
    defaultName: 'snet-app',
    minPrefix: AZURE_IPV4_MIN_PREFIX,
    notes: [],
    source: AZURE_RULES_SOURCES.vnetFaq,
  },
  {
    id: 'gateway',
    label: 'VPN or ExpressRoute gateway',
    requiredName: 'GatewaySubnet',
    defaultName: 'GatewaySubnet',
    minPrefix: 29,
    recommendedPrefix: 27,
    recommendedWhy: '/29 and /28 only fit the Basic VPN SKU; every other SKU needs /27 or larger (/26 to connect 16 ExpressRoute circuits)',
    notes: ['No NSG on this subnet', 'No 0.0.0.0/0 user-defined route; keep BGP route propagation on', 'Deploy nothing else in it'],
    source: AZURE_RULES_SOURCES.vpnGatewaySettings,
  },
  {
    id: 'firewall',
    label: 'Azure Firewall',
    requiredName: 'AzureFirewallSubnet',
    defaultName: 'AzureFirewallSubnet',
    minPrefix: 26,
    notes: ['/26 covers all scaling', 'Subnet NSGs are not supported and are disabled'],
    source: AZURE_RULES_SOURCES.firewallFaq,
  },
  {
    id: 'firewall-management',
    label: 'Azure Firewall management (forced tunnelling, Basic SKU)',
    requiredName: 'AzureFirewallManagementSubnet',
    defaultName: 'AzureFirewallManagementSubnet',
    minPrefix: 26,
    notes: ['The only route allowed is a default route to the Internet', 'Gateway route propagation must be off'],
    source: AZURE_RULES_SOURCES.firewallManagementNic,
  },
  {
    id: 'bastion',
    label: 'Azure Bastion',
    requiredName: 'AzureBastionSubnet',
    defaultName: 'AzureBastionSubnet',
    minPrefix: 26,
    notes: ['Nothing else can be deployed in it', 'Older /27 subnets (before November 2021) still work'],
    source: AZURE_RULES_SOURCES.bastionSettings,
  },
  {
    id: 'route-server',
    label: 'Azure Route Server',
    requiredName: 'RouteServerSubnet',
    defaultName: 'RouteServerSubnet',
    minPrefix: 26,
    notes: ['No user-defined route and no NSG on this subnet', 'One Route Server per VNet; not with IPv6'],
    source: AZURE_RULES_SOURCES.routeServerQuickstart,
  },
  {
    id: 'app-gateway',
    label: 'Application Gateway v2',
    defaultName: 'snet-appgw',
    minPrefix: AZURE_IPV4_MIN_PREFIX,
    recommendedPrefix: 24,
    recommendedWhy: 'Microsoft recommends /24 so the gateway can scale (instances + private frontend IPs + 5 reserved)',
    notes: ['A dedicated subnet: no other resources, no v1 gateways', 'No 0.0.0.0/0 route through a virtual appliance'],
    source: AZURE_RULES_SOURCES.appGatewayInfrastructure,
  },
  {
    id: 'dns-inbound',
    label: 'DNS Private Resolver inbound endpoint',
    defaultName: 'snet-dns-inbound',
    minPrefix: 28,
    maxPrefix: 24,
    notes: ['Delegated to Microsoft.Network/dnsResolvers', 'One endpoint per subnet; no IPv6'],
    source: AZURE_RULES_SOURCES.dnsPrivateResolver,
  },
  {
    id: 'dns-outbound',
    label: 'DNS Private Resolver outbound endpoint',
    defaultName: 'snet-dns-outbound',
    minPrefix: 28,
    maxPrefix: 24,
    notes: ['Delegated to Microsoft.Network/dnsResolvers', 'One endpoint per subnet, nothing else in it; no IPv6'],
    source: AZURE_RULES_SOURCES.dnsPrivateResolver,
  },
]

export const purposeById = (id: string): SubnetPurpose => SUBNET_PURPOSES.find((p) => p.id === id) ?? SUBNET_PURPOSES[0]!

/** The purpose a subnet name implies, for the names Azure reserves. */
export const purposeForName = (name: string): SubnetPurpose | undefined =>
  SUBNET_PURPOSES.find((p) => p.requiredName?.toLowerCase() === name.trim().toLowerCase())
