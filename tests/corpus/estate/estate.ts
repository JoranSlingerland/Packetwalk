/**
 * A synthetic Azure estate, written as Resource Graph rows: the ARM resource
 * JSON (id, name, type, location, resourceGroup, subscriptionId, properties)
 * with the property shapes from the ARM REST reference. Every query in
 * queries/ runs against it through project.ts, so all exports describe the
 * same estate. It matches the older corpus cases: route tables in
 * arg-route-tables/hub-spoke-estate and the spoke VMs' effective routes.
 *
 * Hub and two spokes in West Europe, one VPN gateway to two sites, an Azure
 * Firewall with a policy, private endpoints and private DNS. Deliberate
 * findings, for the importer and the analyzers to catch:
 *
 * - vnet-legacy 10.101.128.0/20 overlaps spoke1 10.101.0.0/16, and has no subnets;
 * - site dc2 announces 10.102.0.0/16, which is spoke2;
 * - spoke2's peering to the hub is LocalNotInSync and doesn't use the hub gateway;
 * - privatelink.blob.core.windows.net is linked to no VNet;
 * - the SQL private endpoint is a manual connection still Pending, with no DNS record;
 * - the A record old-app points at 10.101.3.9, which no NIC holds;
 * - spoke2's subnet links its route table with an upper-case resource group in the id;
 * - rt-hub-shared sends 10.99.0.0/16 to 10.100.5.20, which nothing holds (the NVA pair
 *   behind lb-hub-nva answers on its frontend 10.100.5.10);
 * - spoke1's snet-pe has no route table while its siblings do, so its replies to spoke2
 *   and to on-prem skip the firewall that sends that traffic to it;
 * - spoke2 learns the on-prem ranges over BGP (propagation on), so its replies to
 *   192.168.20.0/24 and 172.16.0.0/16 skip the firewall that the gateway subnet sends
 *   inbound traffic through (as its effective routes in the older corpus case show);
 * - rt-unused is attached to nothing;
 * - nsg-spoke1-app has deny-https-from-jump, which allow-https-from-hub above it already covers;
 * - nsg-spoke2-web allows SSH (22) from anywhere;
 * - nsg-spoke2-old is attached to nothing.
 *
 * A Virtual WAN in North Europe sits beside it: hub vhub-neu with a VPN and
 * an ExpressRoute gateway, a firewall in the hub (a secured hub) using the
 * same policy, a branch site with two links, and vnet-spoke3 connected to the
 * hub. That connection shows only as spoke3's peering to the hub's own VNet,
 * which lives in a Microsoft subscription outside the estate.
 */

export const SUB_HUB = '00000000-0000-0000-0000-000000000001'
export const SUB_SPOKES = '00000000-0000-0000-0000-000000000002'
const LOCATION = 'westeurope'

export interface ArmResource {
  id: string
  name: string
  type: string
  location: string
  resourceGroup: string
  subscriptionId: string
  /** A column of its own in Resource Graph, beside properties. */
  sku?: Record<string, unknown>
  properties: Record<string, unknown>
}

const rid = (sub: string, rg: string, type: string, ...names: string[]) => {
  const [provider, ...kinds] = type.split('/')
  const tail = kinds.map((k, i) => `${k}/${names[i]}`).join('/')
  return `/subscriptions/${sub}/resourceGroups/${rg}/providers/${provider}/${tail}`
}

function resource(sub: string, rg: string, type: string, names: string[], properties: Record<string, unknown>, location = LOCATION): ArmResource {
  return {
    id: rid(sub, rg, type, ...names),
    name: names.at(-1)!,
    // Resource Graph returns the type in lower case.
    type: type.toLowerCase(),
    location,
    resourceGroup: rg,
    subscriptionId: sub,
    properties: { provisioningState: 'Succeeded', ...properties },
  }
}

const ref = (id: string) => ({ id })

// Resource groups
const RG_HUB = 'rg-hub-network'
const RG_DNS = 'rg-hub-dns'
const RG_SPOKE1 = 'rg-spoke1-network'
const RG_SPOKE2 = 'rg-spoke2-network'
const RG_LEGACY = 'rg-legacy'

// IDs used across resources
export const id = {
  vnetHub: rid(SUB_HUB, RG_HUB, 'Microsoft.Network/virtualNetworks', 'vnet-hub'),
  vnetSpoke1: rid(SUB_SPOKES, RG_SPOKE1, 'Microsoft.Network/virtualNetworks', 'vnet-spoke1'),
  vnetSpoke2: rid(SUB_SPOKES, RG_SPOKE2, 'Microsoft.Network/virtualNetworks', 'vnet-spoke2'),
  subnet: (vnetId: string, name: string) => `${vnetId}/subnets/${name}`,
  nsg: (sub: string, rg: string, name: string) => rid(sub, rg, 'Microsoft.Network/networkSecurityGroups', name),
  rt: (sub: string, rg: string, name: string) => rid(sub, rg, 'Microsoft.Network/routeTables', name),
  nic: (sub: string, rg: string, name: string) => rid(sub, rg, 'Microsoft.Network/networkInterfaces', name),
  vm: (sub: string, rg: string, name: string) => rid(sub, rg, 'Microsoft.Compute/virtualMachines', name),
  pe: (name: string) => rid(SUB_SPOKES, RG_SPOKE1, 'Microsoft.Network/privateEndpoints', name),
  vgw: rid(SUB_HUB, RG_HUB, 'Microsoft.Network/virtualNetworkGateways', 'vgw-hub'),
  lgw: (name: string) => rid(SUB_HUB, RG_HUB, 'Microsoft.Network/localNetworkGateways', name),
  policy: rid(SUB_HUB, RG_HUB, 'Microsoft.Network/firewallPolicies', 'afwp-hub'),
}

// --- VNets with subnets and peerings ---------------------------------------

function subnet(vnetId: string, name: string, prefixes: string | string[], extra: Record<string, unknown> = {}) {
  return {
    name,
    id: id.subnet(vnetId, name),
    type: 'Microsoft.Network/virtualNetworks/subnets',
    properties: {
      provisioningState: 'Succeeded',
      // Older subnets carry addressPrefix; dual-stack and newer ones addressPrefixes.
      ...(Array.isArray(prefixes) ? { addressPrefixes: prefixes } : { addressPrefix: prefixes }),
      delegations: [],
      privateEndpointNetworkPolicies: 'Disabled',
      privateLinkServiceNetworkPolicies: 'Enabled',
      ...extra,
    },
  }
}

function peering(
  vnetId: string,
  name: string,
  remote: string,
  remoteSpace: string[],
  flags: { transit?: boolean; remoteGw?: boolean; forwarded?: boolean; sync?: string; state?: string },
) {
  return {
    name,
    id: `${vnetId}/virtualNetworkPeerings/${name}`,
    type: 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings',
    properties: {
      provisioningState: 'Succeeded',
      peeringState: flags.state ?? 'Connected',
      peeringSyncLevel: flags.sync ?? 'FullyInSync',
      remoteVirtualNetwork: ref(remote),
      remoteAddressSpace: { addressPrefixes: remoteSpace },
      allowVirtualNetworkAccess: true,
      allowForwardedTraffic: flags.forwarded ?? false,
      allowGatewayTransit: flags.transit ?? false,
      useRemoteGateways: flags.remoteGw ?? false,
    },
  }
}

const HUB_SPACE = ['10.100.0.0/16', '2001:db8:100::/48']
const SPOKE1_SPACE = ['10.101.0.0/16']
const SPOKE2_SPACE = ['10.102.0.0/16', '2001:db8:102::/48']

const vnetHub = resource(SUB_HUB, RG_HUB, 'Microsoft.Network/virtualNetworks', ['vnet-hub'], {
  addressSpace: { addressPrefixes: HUB_SPACE },
  dhcpOptions: { dnsServers: ['10.100.3.4'] },
  subnets: [
    subnet(id.vnetHub, 'GatewaySubnet', '10.100.0.0/27', { routeTable: ref(id.rt(SUB_HUB, RG_HUB, 'rt-hub-gateway')) }),
    subnet(id.vnetHub, 'AzureFirewallSubnet', '10.100.1.0/26', { routeTable: ref(id.rt(SUB_HUB, RG_HUB, 'rt-hub-azfw')) }),
    subnet(id.vnetHub, 'AzureBastionSubnet', '10.100.2.0/26'),
    subnet(id.vnetHub, 'snet-dns-inbound', '10.100.3.0/28', {
      delegations: [
        {
          name: 'Microsoft.Network.dnsResolvers',
          id: `${id.subnet(id.vnetHub, 'snet-dns-inbound')}/delegations/Microsoft.Network.dnsResolvers`,
          properties: { serviceName: 'Microsoft.Network/dnsResolvers', actions: ['Microsoft.Network/virtualNetworks/subnets/join/action'] },
        },
      ],
    }),
    subnet(id.vnetHub, 'snet-shared', ['10.100.4.0/24'], {
      networkSecurityGroup: ref(id.nsg(SUB_HUB, RG_HUB, 'nsg-hub-shared')),
      routeTable: ref(id.rt(SUB_HUB, RG_HUB, 'rt-hub-shared')),
    }),
    subnet(id.vnetHub, 'snet-nva', ['10.100.5.0/28', '2001:db8:100:1::/64']),
  ],
  virtualNetworkPeerings: [
    peering(id.vnetHub, 'hub-to-spoke1', id.vnetSpoke1, SPOKE1_SPACE, { transit: true, forwarded: true }),
    peering(id.vnetHub, 'hub-to-spoke2', id.vnetSpoke2, SPOKE2_SPACE, { transit: true, forwarded: true }),
  ],
})

const vnetSpoke1 = resource(SUB_SPOKES, RG_SPOKE1, 'Microsoft.Network/virtualNetworks', ['vnet-spoke1'], {
  addressSpace: { addressPrefixes: SPOKE1_SPACE },
  dhcpOptions: { dnsServers: ['10.100.3.4'] },
  subnets: [
    subnet(id.vnetSpoke1, 'snet-app', '10.101.1.0/24', {
      networkSecurityGroup: ref(id.nsg(SUB_SPOKES, RG_SPOKE1, 'nsg-spoke1-app')),
      routeTable: ref(id.rt(SUB_SPOKES, RG_SPOKE1, 'rt-spoke1')),
    }),
    subnet(id.vnetSpoke1, 'snet-data', '10.101.2.0/24', {
      networkSecurityGroup: ref(id.nsg(SUB_SPOKES, RG_SPOKE1, 'nsg-spoke1-data')),
      routeTable: ref(id.rt(SUB_SPOKES, RG_SPOKE1, 'rt-spoke1')),
    }),
    subnet(id.vnetSpoke1, 'snet-pe', '10.101.3.0/27'),
  ],
  virtualNetworkPeerings: [peering(id.vnetSpoke1, 'spoke1-to-hub', id.vnetHub, HUB_SPACE, { remoteGw: true, forwarded: true })],
})

const vnetSpoke2 = resource(SUB_SPOKES, RG_SPOKE2, 'Microsoft.Network/virtualNetworks', ['vnet-spoke2'], {
  addressSpace: { addressPrefixes: SPOKE2_SPACE },
  // No custom DNS: Azure-provided DNS, so the private zones in the hub don't reach it.
  dhcpOptions: { dnsServers: [] },
  subnets: [
    subnet(id.vnetSpoke2, 'snet-web', ['10.102.1.0/24', '2001:db8:102:1::/64'], {
      networkSecurityGroup: ref(id.nsg(SUB_SPOKES, RG_SPOKE2, 'nsg-spoke2-web')),
      routeTable: ref(id.rt(SUB_SPOKES, RG_SPOKE2.toUpperCase(), 'rt-spoke2')),
    }),
    subnet(id.vnetSpoke2, 'snet-aks', '10.102.16.0/20', { routeTable: ref(id.rt(SUB_SPOKES, RG_SPOKE2, 'rt-spoke2')) }),
  ],
  virtualNetworkPeerings: [peering(id.vnetSpoke2, 'spoke2-to-hub', id.vnetHub, ['10.100.0.0/16'], { remoteGw: true, forwarded: true, sync: 'LocalNotInSync' })],
})

const vnetLegacy = resource(SUB_SPOKES, RG_LEGACY, 'Microsoft.Network/virtualNetworks', ['vnet-legacy'], {
  addressSpace: { addressPrefixes: ['10.101.128.0/20'] },
  dhcpOptions: { dnsServers: [] },
  subnets: [],
  virtualNetworkPeerings: [],
})

// --- NSGs --------------------------------------------------------------------

interface Rule {
  name: string
  priority: number
  direction: 'Inbound' | 'Outbound'
  access: 'Allow' | 'Deny'
  protocol: 'Tcp' | 'Udp' | 'Icmp' | '*'
  source: string | string[]
  destination: string | string[]
  ports: string | string[]
  description?: string
}

/** One security rule as ARM writes it: a single value or a list, never both. */
function securityRule(nsgId: string, r: Rule, kind = 'securityRules') {
  const one = (key: string, v: string | string[]) => (Array.isArray(v) ? { [`${key}es`]: v, [key]: undefined } : { [key]: v, [`${key}es`]: [] })
  const portOne = (key: string, v: string | string[]) => (Array.isArray(v) ? { [`${key}s`]: v } : { [key]: v, [`${key}s`]: [] })
  const props = {
    provisioningState: 'Succeeded',
    ...(r.description ? { description: r.description } : {}),
    protocol: r.protocol,
    sourcePortRange: '*',
    sourcePortRanges: [],
    ...portOne('destinationPortRange', r.ports),
    ...one('sourceAddressPrefix', r.source),
    ...one('destinationAddressPrefix', r.destination),
    access: r.access,
    priority: r.priority,
    direction: r.direction,
  }
  return {
    name: r.name,
    id: `${nsgId}/${kind}/${r.name}`,
    type: `Microsoft.Network/networkSecurityGroups/${kind}`,
    properties: JSON.parse(JSON.stringify(props)) as Record<string, unknown>,
  }
}

/** The six rules every NSG has. */
const DEFAULT_RULES: Rule[] = [
  { name: 'AllowVnetInBound', priority: 65000, direction: 'Inbound', access: 'Allow', protocol: '*', source: 'VirtualNetwork', destination: 'VirtualNetwork', ports: '*', description: 'Allow inbound traffic from all VMs in VNET' },
  { name: 'AllowAzureLoadBalancerInBound', priority: 65001, direction: 'Inbound', access: 'Allow', protocol: '*', source: 'AzureLoadBalancer', destination: '*', ports: '*', description: 'Allow inbound traffic from azure load balancer' },
  { name: 'DenyAllInBound', priority: 65500, direction: 'Inbound', access: 'Deny', protocol: '*', source: '*', destination: '*', ports: '*', description: 'Deny all inbound traffic' },
  { name: 'AllowVnetOutBound', priority: 65000, direction: 'Outbound', access: 'Allow', protocol: '*', source: 'VirtualNetwork', destination: 'VirtualNetwork', ports: '*', description: 'Allow outbound traffic from all VMs to all VMs in VNET' },
  { name: 'AllowInternetOutBound', priority: 65001, direction: 'Outbound', access: 'Allow', protocol: '*', source: '*', destination: 'Internet', ports: '*', description: 'Allow outbound traffic from all VMs to Internet' },
  { name: 'DenyAllOutBound', priority: 65500, direction: 'Outbound', access: 'Deny', protocol: '*', source: '*', destination: '*', ports: '*', description: 'Deny all outbound traffic' },
]

function nsg(sub: string, rg: string, name: string, rules: Rule[], attached: { subnets?: string[]; nics?: string[] }) {
  const nsgId = id.nsg(sub, rg, name)
  return resource(sub, rg, 'Microsoft.Network/networkSecurityGroups', [name], {
    securityRules: rules.map((r) => securityRule(nsgId, r)),
    defaultSecurityRules: DEFAULT_RULES.map((r) => securityRule(nsgId, r, 'defaultSecurityRules')),
    ...(attached.subnets ? { subnets: attached.subnets.map(ref) } : {}),
    ...(attached.nics ? { networkInterfaces: attached.nics.map(ref) } : {}),
  })
}

const nsgs = [
  nsg(
    SUB_HUB,
    RG_HUB,
    'nsg-hub-shared',
    [
      { name: 'allow-rdp-from-dc1', priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', source: '192.168.10.0/24', destination: '10.100.4.0/24', ports: '3389' },
      { name: 'deny-internet-inbound', priority: 4000, direction: 'Inbound', access: 'Deny', protocol: '*', source: 'Internet', destination: '*', ports: '*' },
    ],
    { subnets: [id.subnet(id.vnetHub, 'snet-shared')] },
  ),
  nsg(
    SUB_HUB,
    RG_HUB,
    'nsg-vm-jump',
    [{ name: 'allow-ssh-from-dc1', priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', source: '192.168.10.0/24', destination: '*', ports: '22' }],
    { nics: [id.nic(SUB_HUB, RG_HUB, 'nic-hub-jump01')] },
  ),
  nsg(
    SUB_SPOKES,
    RG_SPOKE1,
    'nsg-spoke1-app',
    [
      { name: 'allow-https-from-hub', priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', source: '10.100.4.0/24', destination: '*', ports: '443' },
      // Never applies: allow-https-from-hub already allows all of it.
      { name: 'deny-https-from-jump', priority: 105, direction: 'Inbound', access: 'Deny', protocol: 'Tcp', source: '10.100.4.4', destination: '*', ports: '443' },
      { name: 'allow-app-from-web', priority: 110, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', source: ['10.102.1.0/24', '2001:db8:102:1::/64'], destination: '10.101.1.0/24', ports: ['8080-8081', '9443'] },
      { name: 'deny-all-inbound', priority: 4096, direction: 'Inbound', access: 'Deny', protocol: '*', source: '*', destination: '*', ports: '*' },
    ],
    { subnets: [id.subnet(id.vnetSpoke1, 'snet-app')] },
  ),
  nsg(
    SUB_SPOKES,
    RG_SPOKE1,
    'nsg-spoke1-data',
    [
      { name: 'allow-sql-from-app', priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', source: '10.101.1.0/24', destination: '10.101.2.0/24', ports: '1433' },
      { name: 'deny-vnet-inbound', priority: 4000, direction: 'Inbound', access: 'Deny', protocol: '*', source: 'VirtualNetwork', destination: '*', ports: '*' },
      { name: 'deny-internet-outbound', priority: 4000, direction: 'Outbound', access: 'Deny', protocol: '*', source: '*', destination: 'Internet', ports: '*' },
    ],
    { subnets: [id.subnet(id.vnetSpoke1, 'snet-data')] },
  ),
  nsg(
    SUB_SPOKES,
    RG_SPOKE2,
    'nsg-spoke2-web',
    [
      { name: 'allow-https-internet', priority: 100, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', source: 'Internet', destination: '*', ports: '443' },
      { name: 'allow-icmp-vnet', priority: 200, direction: 'Inbound', access: 'Allow', protocol: 'Icmp', source: 'VirtualNetwork', destination: '*', ports: '*' },
      { name: 'allow-ssh-temp', priority: 300, direction: 'Inbound', access: 'Allow', protocol: 'Tcp', source: '*', destination: '*', ports: ['22', '8080'] },
    ],
    { subnets: [id.subnet(id.vnetSpoke2, 'snet-web')] },
  ),
  nsg(SUB_SPOKES, RG_SPOKE2, 'nsg-spoke2-old', [], {}),
]

// --- Route tables (the routes of arg-route-tables/hub-spoke-estate) --------

function routeTable(sub: string, rg: string, name: string, disableBgp: boolean, routes: [string, string, string, string?][], subnets: string[]) {
  const tableId = id.rt(sub, rg, name)
  return resource(sub, rg, 'Microsoft.Network/routeTables', [name], {
    disableBgpRoutePropagation: disableBgp,
    routes: routes.map(([routeName, prefix, nextHopType, nextHopIp]) => ({
      name: routeName,
      id: `${tableId}/routes/${routeName}`,
      type: 'Microsoft.Network/routeTables/routes',
      properties: { provisioningState: 'Succeeded', addressPrefix: prefix, nextHopType, ...(nextHopIp ? { nextHopIpAddress: nextHopIp } : {}) },
    })),
    subnets: subnets.map(ref),
  })
}

const FW = '10.100.1.4'
const NVA_V6 = '2001:db8:100:1::4'
/** The frontend of the internal load balancer in front of the NVA pair. */
const NVA_LB = '10.100.5.10'

const routeTables = [
  routeTable(SUB_SPOKES, RG_SPOKE1, 'rt-spoke1', true, [['default-to-fw', '0.0.0.0/0', 'VirtualAppliance', FW]], [
    id.subnet(id.vnetSpoke1, 'snet-app'),
    id.subnet(id.vnetSpoke1, 'snet-data'),
  ]),
  routeTable(
    SUB_SPOKES,
    RG_SPOKE2,
    'rt-spoke2',
    false,
    [
      ['default-to-fw', '0.0.0.0/0', 'VirtualAppliance', FW],
      ['spoke1-via-fw', '10.101.0.0/16', 'VirtualAppliance', FW],
      ['onprem-dc-via-fw', '192.168.10.0/24', 'VirtualAppliance', FW],
      ['quarantine-blackhole', '10.66.0.0/16', 'None'],
      ['default-v6-to-fw', '::/0', 'VirtualAppliance', NVA_V6],
    ],
    [id.subnet(id.vnetSpoke2, 'snet-web'), id.subnet(id.vnetSpoke2, 'snet-aks')],
  ),
  routeTable(
    SUB_HUB,
    RG_HUB,
    'rt-hub-gateway',
    false,
    [
      ['spoke1-via-fw', '10.101.0.0/16', 'VirtualAppliance', FW],
      ['spoke2-via-fw', '10.102.0.0/16', 'VirtualAppliance', FW],
      ['spoke2-v6-via-fw', '2001:db8:102::/48', 'VirtualAppliance', NVA_V6],
    ],
    [id.subnet(id.vnetHub, 'GatewaySubnet')],
  ),
  routeTable(
    SUB_HUB,
    RG_HUB,
    'rt-hub-azfw',
    false,
    [
      ['default-to-internet', '0.0.0.0/0', 'Internet'],
      ['onprem-via-gw', '192.168.0.0/16', 'VirtualNetworkGateway'],
    ],
    [id.subnet(id.vnetHub, 'AzureFirewallSubnet')],
  ),
  routeTable(
    SUB_HUB,
    RG_HUB,
    'rt-hub-shared',
    false,
    [
      ['dc2-via-nva', '172.16.0.0/16', 'VirtualAppliance', NVA_LB],
      ['old-nva', '10.99.0.0/16', 'VirtualAppliance', '10.100.5.20'],
    ],
    [id.subnet(id.vnetHub, 'snet-shared')],
  ),
  routeTable(SUB_HUB, RG_HUB, 'rt-unused', false, [], []),
]

// --- NICs ----------------------------------------------------------------------

function nic(
  sub: string,
  rg: string,
  name: string,
  configs: { name: string; ip: string; subnet: string; primary?: boolean }[],
  extra: { vm?: string; privateEndpoint?: string; nsg?: string; forwarding?: boolean } = {},
) {
  const nicId = id.nic(sub, rg, name)
  return resource(sub, rg, 'Microsoft.Network/networkInterfaces', [name], {
    ipConfigurations: configs.map((c, i) => ({
      name: c.name,
      id: `${nicId}/ipConfigurations/${c.name}`,
      type: 'Microsoft.Network/networkInterfaces/ipConfigurations',
      properties: {
        provisioningState: 'Succeeded',
        privateIPAddress: c.ip,
        privateIPAllocationMethod: extra.privateEndpoint ? 'Dynamic' : 'Static',
        privateIPAddressVersion: c.ip.includes(':') ? 'IPv6' : 'IPv4',
        subnet: ref(c.subnet),
        primary: c.primary ?? i === 0,
      },
    })),
    enableIPForwarding: extra.forwarding ?? false,
    enableAcceleratedNetworking: false,
    ...(extra.vm ? { virtualMachine: ref(extra.vm) } : {}),
    ...(extra.privateEndpoint ? { privateEndpoint: ref(extra.privateEndpoint) } : {}),
    ...(extra.nsg ? { networkSecurityGroup: ref(extra.nsg) } : {}),
  })
}

const RG_SPOKE1_APP = 'rg-spoke1-app'
const RG_SPOKE2_APP = 'rg-spoke2-app'

const nics = [
  nic(SUB_HUB, RG_HUB, 'nic-hub-jump01', [{ name: 'ipconfig1', ip: '10.100.4.4', subnet: id.subnet(id.vnetHub, 'snet-shared') }], {
    vm: id.vm(SUB_HUB, RG_HUB, 'vm-hub-jump01'),
    nsg: id.nsg(SUB_HUB, RG_HUB, 'nsg-vm-jump'),
  }),
  nic(
    SUB_HUB,
    RG_HUB,
    'nic-hub-nva01',
    [
      { name: 'ipconfig-v4', ip: '10.100.5.4', subnet: id.subnet(id.vnetHub, 'snet-nva') },
      { name: 'ipconfig-v6', ip: NVA_V6, subnet: id.subnet(id.vnetHub, 'snet-nva') },
    ],
    { vm: id.vm(SUB_HUB, RG_HUB, 'vm-hub-nva01'), forwarding: true },
  ),
  nic(SUB_HUB, RG_HUB, 'nic-hub-nva02', [{ name: 'ipconfig-v4', ip: '10.100.5.5', subnet: id.subnet(id.vnetHub, 'snet-nva') }], {
    vm: id.vm(SUB_HUB, RG_HUB, 'vm-hub-nva02'),
    forwarding: true,
  }),
  nic(SUB_SPOKES, RG_SPOKE1_APP, 'nic-spoke1-vm01', [{ name: 'ipconfig1', ip: '10.101.1.4', subnet: id.subnet(id.vnetSpoke1, 'snet-app') }], {
    vm: id.vm(SUB_SPOKES, RG_SPOKE1_APP, 'spoke1-vm01'),
  }),
  nic(SUB_SPOKES, RG_SPOKE1_APP, 'nic-spoke1-vm02', [{ name: 'ipconfig1', ip: '10.101.1.5', subnet: id.subnet(id.vnetSpoke1, 'snet-app') }], {
    vm: id.vm(SUB_SPOKES, RG_SPOKE1_APP, 'spoke1-vm02'),
  }),
  nic(SUB_SPOKES, RG_SPOKE1_APP, 'nic-spoke1-sql01', [{ name: 'ipconfig1', ip: '10.101.2.4', subnet: id.subnet(id.vnetSpoke1, 'snet-data') }], {
    vm: id.vm(SUB_SPOKES, RG_SPOKE1_APP, 'spoke1-sql01'),
  }),
  nic(
    SUB_SPOKES,
    RG_SPOKE2_APP,
    'nic-spoke2-vm01',
    [
      { name: 'ipconfig1', ip: '10.102.1.4', subnet: id.subnet(id.vnetSpoke2, 'snet-web') },
      { name: 'ipconfig-v6', ip: '2001:db8:102:1::4', subnet: id.subnet(id.vnetSpoke2, 'snet-web') },
    ],
    { vm: id.vm(SUB_SPOKES, RG_SPOKE2_APP, 'spoke2-vm01') },
  ),
  // Private endpoint NICs: Azure names them <endpoint>.nic.<guid>, in the endpoint's resource group.
  nic(
    SUB_SPOKES,
    RG_SPOKE1,
    'pe-kv-spoke1.nic.3f2a1c4e-0000-4000-8000-000000000001',
    [{ name: 'privateEndpointIpConfig.3f2a1c4e-0000-4000-8000-000000000001', ip: '10.101.3.4', subnet: id.subnet(id.vnetSpoke1, 'snet-pe') }],
    { privateEndpoint: id.pe('pe-kv-spoke1') },
  ),
  nic(
    SUB_SPOKES,
    RG_SPOKE1,
    'pe-sql-spoke1.nic.3f2a1c4e-0000-4000-8000-000000000002',
    [{ name: 'privateEndpointIpConfig.3f2a1c4e-0000-4000-8000-000000000002', ip: '10.101.3.5', subnet: id.subnet(id.vnetSpoke1, 'snet-pe') }],
    { privateEndpoint: id.pe('pe-sql-spoke1') },
  ),
]

// --- Private endpoints and private DNS ---------------------------------------

function connection(peId: string, name: string, target: string, groupIds: string[], status: 'Approved' | 'Pending') {
  return {
    name,
    id: `${peId}/privateLinkServiceConnections/${name}`,
    type: 'Microsoft.Network/privateEndpoints/privateLinkServiceConnections',
    properties: {
      provisioningState: 'Succeeded',
      privateLinkServiceId: target,
      groupIds,
      privateLinkServiceConnectionState: { status, description: status === 'Approved' ? 'Auto-Approved' : 'Waiting for approval', actionsRequired: 'None' },
    },
  }
}

const KV = rid(SUB_SPOKES, RG_SPOKE1_APP, 'Microsoft.KeyVault/vaults', 'kv-spoke1-app')
const SQL = rid(SUB_SPOKES, RG_SPOKE1_APP, 'Microsoft.Sql/servers', 'sql-spoke1-app')

const privateEndpoints = [
  resource(SUB_SPOKES, RG_SPOKE1, 'Microsoft.Network/privateEndpoints', ['pe-kv-spoke1'], {
    subnet: ref(id.subnet(id.vnetSpoke1, 'snet-pe')),
    privateLinkServiceConnections: [connection(id.pe('pe-kv-spoke1'), 'pe-kv-spoke1', KV, ['vault'], 'Approved')],
    manualPrivateLinkServiceConnections: [],
    customDnsConfigs: [{ fqdn: 'kv-spoke1-app.vault.azure.net', ipAddresses: ['10.101.3.4'] }],
    networkInterfaces: [ref(id.nic(SUB_SPOKES, RG_SPOKE1, 'pe-kv-spoke1.nic.3f2a1c4e-0000-4000-8000-000000000001'))],
  }),
  resource(SUB_SPOKES, RG_SPOKE1, 'Microsoft.Network/privateEndpoints', ['pe-sql-spoke1'], {
    subnet: ref(id.subnet(id.vnetSpoke1, 'snet-pe')),
    privateLinkServiceConnections: [],
    manualPrivateLinkServiceConnections: [connection(id.pe('pe-sql-spoke1'), 'pe-sql-spoke1', SQL, ['sqlServer'], 'Pending')],
    customDnsConfigs: [{ fqdn: 'sql-spoke1-app.database.windows.net', ipAddresses: ['10.101.3.5'] }],
    networkInterfaces: [ref(id.nic(SUB_SPOKES, RG_SPOKE1, 'pe-sql-spoke1.nic.3f2a1c4e-0000-4000-8000-000000000002'))],
  }),
]

const zone = (name: string) =>
  resource(SUB_HUB, RG_DNS, 'Microsoft.Network/privateDnsZones', [name], { numberOfRecordSets: 1, numberOfVirtualNetworkLinks: 0 }, 'global')
const zoneLink = (zoneName: string, link: string, vnetId: string) =>
  resource(SUB_HUB, RG_DNS, 'Microsoft.Network/privateDnsZones/virtualNetworkLinks', [zoneName, link], {
    virtualNetwork: ref(vnetId),
    registrationEnabled: false,
    virtualNetworkLinkState: 'Completed',
  }, 'global')

const privateDns = [
  zone('privatelink.vaultcore.azure.net'),
  zone('privatelink.database.windows.net'),
  zone('privatelink.blob.core.windows.net'),
  zoneLink('privatelink.vaultcore.azure.net', 'link-hub', id.vnetHub),
  zoneLink('privatelink.vaultcore.azure.net', 'link-spoke1', id.vnetSpoke1),
  zoneLink('privatelink.database.windows.net', 'link-hub', id.vnetHub),
]

const aRecord = (zoneName: string, name: string, ips: string[]) =>
  resource(SUB_HUB, RG_DNS, 'Microsoft.Network/privateDnsZones/A', [zoneName, name], {
    fqdn: `${name}.${zoneName}.`,
    ttl: 10,
    aRecords: ips.map((ipv4Address) => ({ ipv4Address })),
    isAutoRegistered: false,
  }, 'global')

/** Rows of the dnsresources table. */
export const DNS_RESOURCES: ArmResource[] = [
  aRecord('privatelink.vaultcore.azure.net', 'kv-spoke1-app', ['10.101.3.4']),
  aRecord('privatelink.vaultcore.azure.net', 'old-app', ['10.101.3.9']),
]

// --- Gateways and sites --------------------------------------------------------

const hybrid = [
  resource(SUB_HUB, RG_HUB, 'Microsoft.Network/virtualNetworkGateways', ['vgw-hub'], {
    gatewayType: 'Vpn',
    vpnType: 'RouteBased',
    vpnGatewayGeneration: 'Generation2',
    sku: { name: 'VpnGw2AZ', tier: 'VpnGw2AZ' },
    activeActive: false,
    enableBgp: true,
    ipConfigurations: [
      {
        name: 'default',
        id: `${id.vgw}/ipConfigurations/default`,
        properties: { privateIPAllocationMethod: 'Dynamic', subnet: ref(id.subnet(id.vnetHub, 'GatewaySubnet')), publicIPAddress: ref(rid(SUB_HUB, RG_HUB, 'Microsoft.Network/publicIPAddresses', 'pip-vgw-hub')) },
      },
    ],
    bgpSettings: { asn: 65515, bgpPeeringAddress: '10.100.0.30', peerWeight: 0 },
  }),
  resource(SUB_HUB, RG_HUB, 'Microsoft.Network/localNetworkGateways', ['lgw-dc1'], {
    gatewayIpAddress: '203.0.113.10',
    localNetworkAddressSpace: { addressPrefixes: ['192.168.10.0/24', '192.168.20.0/24'] },
  }),
  resource(SUB_HUB, RG_HUB, 'Microsoft.Network/localNetworkGateways', ['lgw-dc2'], {
    gatewayIpAddress: '198.51.100.20',
    localNetworkAddressSpace: { addressPrefixes: ['172.16.0.0/16', '10.102.0.0/16'] },
    bgpSettings: { asn: 65020, bgpPeeringAddress: '172.16.255.1', peerWeight: 0 },
  }),
  resource(SUB_HUB, RG_HUB, 'Microsoft.Network/connections', ['cn-dc1'], {
    connectionType: 'IPsec',
    connectionProtocol: 'IKEv2',
    virtualNetworkGateway1: ref(id.vgw),
    localNetworkGateway2: ref(id.lgw('lgw-dc1')),
    enableBgp: false,
    routingWeight: 0,
  }),
  resource(SUB_HUB, RG_HUB, 'Microsoft.Network/connections', ['cn-dc2'], {
    connectionType: 'IPsec',
    connectionProtocol: 'IKEv2',
    virtualNetworkGateway1: ref(id.vgw),
    localNetworkGateway2: ref(id.lgw('lgw-dc2')),
    enableBgp: true,
    routingWeight: 0,
  }),
]

// --- Azure Firewall and its policy -------------------------------------------

const firewall = resource(SUB_HUB, RG_HUB, 'Microsoft.Network/azureFirewalls', ['afw-hub'], {
  sku: { name: 'AZFW_VNet', tier: 'Standard' },
  threatIntelMode: 'Alert',
  firewallPolicy: ref(id.policy),
  ipConfigurations: [
    {
      name: 'ipconfig1',
      id: `${rid(SUB_HUB, RG_HUB, 'Microsoft.Network/azureFirewalls', 'afw-hub')}/azureFirewallIpConfigurations/ipconfig1`,
      properties: {
        privateIPAddress: FW,
        subnet: ref(id.subnet(id.vnetHub, 'AzureFirewallSubnet')),
        publicIPAddress: ref(rid(SUB_HUB, RG_HUB, 'Microsoft.Network/publicIPAddresses', 'pip-afw-hub')),
      },
    },
  ],
})

const policy = resource(SUB_HUB, RG_HUB, 'Microsoft.Network/firewallPolicies', ['afwp-hub'], {
  sku: { tier: 'Standard' },
  threatIntelMode: 'Alert',
  firewalls: [ref(firewall.id)],
  ruleCollectionGroups: [ref(`${id.policy}/ruleCollectionGroups/rcg-dnat`), ref(`${id.policy}/ruleCollectionGroups/rcg-platform`)],
})

const empty = { sourceIpGroups: [], destinationIpGroups: [], destinationFqdns: [] }

const ruleGroup = (name: string, priority: number, ruleCollections: unknown[]) =>
  resource(SUB_HUB, RG_HUB, 'Microsoft.Network/firewallPolicies/ruleCollectionGroups', ['afwp-hub', name], { priority, ruleCollections })

/** Rows of the networkresources table. */
export const NETWORK_RESOURCES: ArmResource[] = [
  ruleGroup('rcg-dnat', 100, [
    {
      ruleCollectionType: 'FirewallPolicyNatRuleCollection',
      name: 'dnat-web',
      priority: 100,
      action: { type: 'DNAT' },
      rules: [
        {
          ruleType: 'NatRule',
          name: 'https-to-web01',
          ipProtocols: ['TCP'],
          sourceAddresses: ['*'],
          destinationAddresses: ['198.51.100.50'],
          destinationPorts: ['443'],
          translatedAddress: '10.102.1.4',
          translatedPort: '443',
          sourceIpGroups: [],
        },
      ],
    },
  ]),
  ruleGroup('rcg-platform', 200, [
    {
      ruleCollectionType: 'FirewallPolicyFilterRuleCollection',
      name: 'net-east-west',
      priority: 100,
      action: { type: 'Allow' },
      rules: [
        { ruleType: 'NetworkRule', name: 'web-to-app', ipProtocols: ['TCP'], sourceAddresses: ['10.102.1.0/24'], destinationAddresses: ['10.101.1.0/24'], destinationPorts: ['8080-8081', '9443'], ...empty },
        { ruleType: 'NetworkRule', name: 'spokes-to-dc-dns', ipProtocols: ['UDP', 'TCP'], sourceAddresses: ['10.101.0.0/16', '10.102.0.0/16'], destinationAddresses: ['192.168.10.10'], destinationPorts: ['53'], ...empty },
      ],
    },
    {
      ruleCollectionType: 'FirewallPolicyFilterRuleCollection',
      name: 'deny-quarantine',
      priority: 150,
      action: { type: 'Deny' },
      rules: [{ ruleType: 'NetworkRule', name: 'block-quarantine', ipProtocols: ['Any'], sourceAddresses: ['10.66.0.0/16'], destinationAddresses: ['*'], destinationPorts: ['*'], ...empty }],
    },
    {
      ruleCollectionType: 'FirewallPolicyFilterRuleCollection',
      name: 'app-internet',
      priority: 200,
      action: { type: 'Allow' },
      rules: [
        {
          ruleType: 'ApplicationRule',
          name: 'linux-updates',
          protocols: [
            { protocolType: 'Http', port: 80 },
            { protocolType: 'Https', port: 443 },
          ],
          sourceAddresses: ['10.101.0.0/16', '10.102.0.0/16'],
          targetFqdns: ['*.ubuntu.com', 'packages.microsoft.com'],
          fqdnTags: [],
          webCategories: [],
          sourceIpGroups: [],
          terminateTLS: false,
        },
        {
          ruleType: 'ApplicationRule',
          name: 'windows-update',
          protocols: [{ protocolType: 'Https', port: 443 }],
          sourceAddresses: ['10.100.4.0/24'],
          targetFqdns: [],
          fqdnTags: ['WindowsUpdate'],
          webCategories: [],
          sourceIpGroups: [],
          terminateTLS: false,
        },
      ],
    },
  ]),
]


// --- Virtual WAN -----------------------------------------------------------------

const RG_VWAN = 'rg-vwan'
const RG_SPOKE3 = 'rg-spoke3-network'
const NEU = 'northeurope'
const VWAN = rid(SUB_HUB, RG_VWAN, 'Microsoft.Network/virtualWans', 'vwan-corp')
const VHUB = rid(SUB_HUB, RG_VWAN, 'Microsoft.Network/virtualHubs', 'vhub-neu')
const VPNGW = rid(SUB_HUB, RG_VWAN, 'Microsoft.Network/vpnGateways', 'vpngw-vhub-neu')
const ERGW = rid(SUB_HUB, RG_VWAN, 'Microsoft.Network/expressRouteGateways', 'ergw-vhub-neu')
const SITE = rid(SUB_HUB, RG_VWAN, 'Microsoft.Network/vpnSites', 'site-branch1')
const HUB_FW = rid(SUB_HUB, RG_VWAN, 'Microsoft.Network/azureFirewalls', 'afw-vhub-neu')
const DEFAULT_RT = `${VHUB}/hubRouteTables/defaultRouteTable`
const CIRCUIT = rid(SUB_HUB, RG_VWAN, 'Microsoft.Network/expressRouteCircuits', 'erc-dc1')
/** The hub's own VNet, managed by Microsoft in a subscription of theirs. */
export const HUB_MANAGED_VNET =
  '/subscriptions/11111111-2222-3333-4444-555555555555/resourceGroups/RG_vhub-neu_6f0c2b1a-0000-4000-8000-0000000000aa/providers/Microsoft.Network/virtualNetworks/HV_vhub-neu_6f0c2b1a-0000-4000-8000-0000000000aa'

const routing = { associatedRouteTable: ref(DEFAULT_RT), propagatedRouteTables: { labels: ['default'], ids: [ref(DEFAULT_RT)] }, vnetRoutes: { staticRoutes: [] } }

const vwanResources = [
  resource(SUB_HUB, RG_VWAN, 'Microsoft.Network/virtualWans', ['vwan-corp'], {
    type: 'Standard',
    allowBranchToBranchTraffic: true,
    allowVnetToVnetTraffic: true,
    disableVpnEncryption: false,
    virtualHubs: [ref(VHUB)],
    vpnSites: [ref(SITE)],
  }),
  resource(
    SUB_HUB,
    RG_VWAN,
    'Microsoft.Network/virtualHubs',
    ['vhub-neu'],
    {
      virtualWan: ref(VWAN),
      addressPrefix: '10.200.0.0/23',
      sku: 'Standard',
      routingState: 'Provisioned',
      hubRoutingPreference: 'ExpressRoute',
      virtualRouterAsn: 65515,
      virtualRouterIps: ['10.200.0.68', '10.200.0.69'],
      allowBranchToBranchTraffic: true,
      vpnGateway: ref(VPNGW),
      expressRouteGateway: ref(ERGW),
      azureFirewall: ref(HUB_FW),
      routeTable: { routes: [] },
    },
    NEU,
  ),
  resource(
    SUB_HUB,
    RG_VWAN,
    'Microsoft.Network/vpnGateways',
    ['vpngw-vhub-neu'],
    {
      virtualHub: ref(VHUB),
      vpnGatewayScaleUnit: 1,
      bgpSettings: {
        asn: 65515,
        bgpPeeringAddress: '10.200.0.12,10.200.0.13',
        peerWeight: 0,
        bgpPeeringAddresses: [
          { ipconfigurationId: `${VPNGW}/ipConfigurations/Instance0`, defaultBgpIpAddresses: ['10.200.0.12'], customBgpIpAddresses: [], tunnelIpAddresses: ['198.51.100.71'] },
          { ipconfigurationId: `${VPNGW}/ipConfigurations/Instance1`, defaultBgpIpAddresses: ['10.200.0.13'], customBgpIpAddresses: [], tunnelIpAddresses: ['198.51.100.72'] },
        ],
      },
      connections: [
        {
          name: 'cn-site-branch1',
          id: `${VPNGW}/vpnConnections/cn-site-branch1`,
          properties: {
            provisioningState: 'Succeeded',
            remoteVpnSite: ref(SITE),
            connectionStatus: 'Connected',
            enableInternetSecurity: false,
            routingConfiguration: routing,
            vpnLinkConnections: ['link-isp1', 'link-isp2'].map((link) => ({
              name: link,
              id: `${VPNGW}/vpnConnections/cn-site-branch1/vpnLinkConnections/${link}`,
              properties: { vpnSiteLink: ref(`${SITE}/vpnSiteLinks/${link}`), vpnConnectionProtocolType: 'IKEv2', enableBgp: true, connectionStatus: 'Connected' },
            })),
          },
        },
      ],
    },
    NEU,
  ),
  resource(
    SUB_HUB,
    RG_VWAN,
    'Microsoft.Network/expressRouteGateways',
    ['ergw-vhub-neu'],
    {
      virtualHub: ref(VHUB),
      autoScaleConfiguration: { bounds: { min: 1, max: 1 } },
      expressRouteConnections: [
        {
          name: 'cn-erc-dc1',
          id: `${ERGW}/expressRouteConnections/cn-erc-dc1`,
          properties: {
            provisioningState: 'Succeeded',
            expressRouteCircuitPeering: ref(`${CIRCUIT}/peerings/AzurePrivatePeering`),
            routingWeight: 0,
            enableInternetSecurity: false,
            routingConfiguration: routing,
          },
        },
      ],
    },
    NEU,
  ),
  resource(
    SUB_HUB,
    RG_VWAN,
    'Microsoft.Network/vpnSites',
    ['site-branch1'],
    {
      virtualWan: ref(VWAN),
      addressSpace: { addressPrefixes: ['10.40.0.0/16'] },
      deviceProperties: { deviceVendor: 'Generic', linkSpeedInMbps: 0 },
      vpnSiteLinks: [
        {
          name: 'link-isp1',
          id: `${SITE}/vpnSiteLinks/link-isp1`,
          properties: { ipAddress: '203.0.113.40', bgpProperties: { asn: 65040, bgpPeeringAddress: '10.40.255.1' }, linkProperties: { linkProviderName: 'ISP One', linkSpeedInMbps: 500 } },
        },
        {
          name: 'link-isp2',
          id: `${SITE}/vpnSiteLinks/link-isp2`,
          properties: { fqdn: 'branch1-isp2.example.net', bgpProperties: { asn: 65040, bgpPeeringAddress: '10.40.255.2' }, linkProperties: { linkProviderName: 'ISP Two', linkSpeedInMbps: 100 } },
        },
      ],
    },
    NEU,
  ),
  resource(
    SUB_HUB,
    RG_VWAN,
    'Microsoft.Network/azureFirewalls',
    ['afw-vhub-neu'],
    {
      sku: { name: 'AZFW_Hub', tier: 'Premium' },
      virtualHub: ref(VHUB),
      firewallPolicy: ref(id.policy),
      hubIPAddresses: { privateIPAddress: '10.200.0.132', publicIPs: { count: 1, addresses: [{ address: '198.51.100.80' }] } },
      ipConfigurations: [],
    },
    NEU,
  ),
  resource(
    SUB_SPOKES,
    RG_SPOKE3,
    'Microsoft.Network/virtualNetworks',
    ['vnet-spoke3'],
    {
      addressSpace: { addressPrefixes: ['10.201.0.0/16'] },
      dhcpOptions: { dnsServers: [] },
      subnets: [subnet(rid(SUB_SPOKES, RG_SPOKE3, 'Microsoft.Network/virtualNetworks', 'vnet-spoke3'), 'snet-app', '10.201.1.0/24')],
      virtualNetworkPeerings: [
        peering(
          rid(SUB_SPOKES, RG_SPOKE3, 'Microsoft.Network/virtualNetworks', 'vnet-spoke3'),
          'RemoteVnetToHubPeering_6f0c2b1a-0000-4000-8000-0000000000bb',
          HUB_MANAGED_VNET,
          ['10.200.0.0/23'],
          { remoteGw: true, forwarded: true },
        ),
      ],
    },
    NEU,
  ),
]

// --- Internal load balancer in front of the NVA pair ------------------------------

const LB = rid(SUB_HUB, RG_HUB, 'Microsoft.Network/loadBalancers', 'lb-hub-nva')
const loadBalancer: ArmResource = {
  ...resource(SUB_HUB, RG_HUB, 'Microsoft.Network/loadBalancers', ['lb-hub-nva'], {
    frontendIPConfigurations: [
      {
        name: 'fe-nva',
        id: `${LB}/frontendIPConfigurations/fe-nva`,
        properties: { privateIPAddress: NVA_LB, privateIPAllocationMethod: 'Static', privateIPAddressVersion: 'IPv4', subnet: ref(id.subnet(id.vnetHub, 'snet-nva')) },
      },
    ],
    backendAddressPools: [
      {
        name: 'pool-nva',
        id: `${LB}/backendAddressPools/pool-nva`,
        properties: {
          backendIPConfigurations: ['nic-hub-nva01', 'nic-hub-nva02'].map((n) => ref(`${id.nic(SUB_HUB, RG_HUB, n)}/ipConfigurations/ipconfig-v4`)),
        },
      },
    ],
    loadBalancingRules: [
      {
        name: 'ha-ports',
        id: `${LB}/loadBalancingRules/ha-ports`,
        properties: {
          frontendIPConfiguration: ref(`${LB}/frontendIPConfigurations/fe-nva`),
          backendAddressPool: ref(`${LB}/backendAddressPools/pool-nva`),
          protocol: 'All',
          frontendPort: 0,
          backendPort: 0,
          enableFloatingIP: false,
          idleTimeoutInMinutes: 4,
          loadDistribution: 'Default',
        },
      },
    ],
    probes: [],
  }),
  sku: { name: 'Standard', tier: 'Regional' },
}

/** Rows of the resources table. */
export const RESOURCES: ArmResource[] = [
  vnetHub,
  vnetSpoke1,
  vnetSpoke2,
  vnetLegacy,
  ...nsgs,
  ...routeTables,
  ...nics,
  ...privateEndpoints,
  ...privateDns,
  ...hybrid,
  firewall,
  policy,
  ...vwanResources,
  loadBalancer,
]
