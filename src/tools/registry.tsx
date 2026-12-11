import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

export type ToolGroup = 'Addresses' | 'Troubleshoot' | 'Azure design' | 'Azure estate' | 'Reference'

export interface ToolDef {
  /** URL path segment; one URL per tool. */
  slug: string
  title: string
  description: string
  group: ToolGroup
  /** Release the tool lands in, from the build plan. */
  release: 1 | 2 | 3 | 4
  /** Other words the command palette finds it by, such as the tool's old names. */
  keywords?: string
  /** Can call the lookup server (with online lookups on); marked with a globe in the menus. */
  online?: true
  /** Absent until the tool is built; the page then shows a placeholder. */
  component?: LazyExoticComponent<ComponentType>
}

export const tools: ToolDef[] = [
  // Addresses: one address, prefix or list
  {
    slug: 'subnet',
    title: 'Subnet calculator',
    group: 'Addresses',
    release: 1,
    description: 'A prefix, address, mask or range: network and Azure subnet facts, every mask and address form, a range as prefixes.',
    keywords: 'converters convert mask wildcard prefix length binary hex ipv6 expand compress reverse dns range to cidrs cidr',
    component: lazy(() => import('./subnet/SubnetCalculator')),
  },
  {
    slug: 'lists',
    title: 'IP lists',
    group: 'Addresses',
    release: 1,
    description: 'Clean up, summarize, check overlaps in, subtract from or compare lists of addresses and prefixes.',
    keywords:
      'ip list cleaner clean sort dedupe validate summarize summarise aggregate set operations subtract free space compare diff contains overlap duplicate',
    component: lazy(() => import('./lists/IpLists')),
  },
  {
    slug: 'what-is',
    title: 'IP lookup',
    group: 'Addresses',
    release: 1,
    description: 'What an address is: private, CGNAT, documentation or Azure special; with online lookups, its network, location and reputation.',
    keywords: 'what is this ip what is my ip whois geo asn bgp rpki rdap reverse dns blocklist abuseipdb rfc1918 private cgnat',
    online: true,
    component: lazy(() => import('./what-is/WhatIsThisIp')),
  },

  // Troubleshoot: a name, port, certificate or route that misbehaves
  {
    slug: 'dns',
    title: 'DNS trace',
    group: 'Troubleshoot',
    release: 1,
    description: 'Resolve a name from the root down: every referral and CNAME step.',
    online: true,
    component: lazy(() => import('./dns/DnsTrace')),
  },
  {
    slug: 'port-check',
    title: 'Port check',
    group: 'Troubleshoot',
    release: 1,
    description: 'Is a TCP port reachable from the internet: open, closed or filtered.',
    keywords: 'port checker tcp open closed filtered reachable firewall',
    online: true,
    component: lazy(() => import('./ports/PortChecker')),
  },
  {
    slug: 'certificates',
    title: 'Certificates',
    group: 'Troubleshoot',
    release: 1,
    description: 'Decode certificates, chains, requests and keys; read the certificate a site serves.',
    online: true,
    component: lazy(() => import('./certs/Certificates')),
  },
  {
    slug: 'route-lookup',
    title: 'Route lookup',
    group: 'Troubleshoot',
    release: 1,
    description: 'Longest-prefix match across route tables, including Azure effective routes.',
    component: lazy(() => import('./route-lookup/RouteLookup')),
  },

  // Azure design: plan new networks
  {
    slug: 'network-planner',
    title: 'Network planner',
    group: 'Azure design',
    release: 2,
    description:
      "Plan networks and subnets as text or with controls, size subnets for AKS and other Azure services, check them against Azure's rules, and export.",
    keywords:
      'vlsm subnetting split equal vnet planner hub spoke designer supernet bicep cli workload sizing aks app service container apps sql managed instance postgresql pods nodes azure subnets subnet rules gateway bastion firewall reserved',
    component: lazy(() => import('./planner/NetworkPlanner')),
  },
  {
    slug: 'private-endpoints',
    title: 'Private endpoint DNS',
    group: 'Azure design',
    release: 2,
    description: 'Privatelink DNS zone and sub-resource per service.',
    keywords: 'private endpoint helper privatelink dns zone sub-resource',
    component: lazy(() => import('./private-endpoints/PrivateEndpoints')),
  },

  // Azure estate: export, import, then analyse, in that order
  {
    slug: 'queries',
    title: 'Resource Graph queries',
    group: 'Azure estate',
    release: 3,
    description: 'KQL to export VNets, peerings, NSGs, routes, NICs, private endpoints, gateways and firewalls.',
    keywords: 'kql arg resource graph export import az graph query',
    component: lazy(() => import('./queries/QueryLibrary')),
  },
  {
    slug: 'imports',
    title: 'Imported data',
    group: 'Azure estate',
    release: 3,
    description: 'Drop in Resource Graph results; they stay in this browser.',
    keywords: 'import drop upload csv json resource graph results forget imports',
    component: lazy(() => import('./imports/Imports')),
  },
  {
    slug: 'checks',
    title: 'Estate checks',
    group: 'Azure estate',
    release: 3,
    description: 'Findings from the imported Azure config: address overlaps, peering problems and more.',
    keywords: 'lint linter overlap peering findings audit estate udr',
    component: lazy(() => import('./checks/EstateChecks')),
  },
  {
    slug: 'topology',
    title: 'Topology',
    group: 'Azure estate',
    release: 4,
    description: 'VNets and peerings, with mismatched peering flags highlighted.',
    keywords: 'topology diagram map peering hub spoke vnet vwan',
    component: lazy(() => import('./topology/Topology')),
  },
  {
    slug: 'nsg',
    title: 'NSG flow check',
    group: 'Azure estate',
    release: 4,
    description: 'Which rule allows or denies a flow, and why.',
    keywords: 'nsg network security group rule flow allow deny evaluate nsg evaluator',
    component: lazy(() => import('./nsg/NsgEvaluator')),
  },
  {
    slug: 'service-tags',
    title: 'Service tags',
    group: 'Azure estate',
    release: 3,
    description: 'Which tags contain an IP, which prefixes a tag holds.',
    keywords: 'service tag azure ip range prefix servicetags microsoft service tag lookup',
    online: true,
    component: lazy(() => import('./service-tags/ServiceTags')),
  },

  // Reference: tables and explainers
  {
    slug: 'reference',
    title: 'Quick reference',
    group: 'Reference',
    release: 1,
    description: 'Ports and protocols; MTU and MSS; subnet sizes; Azure subnet rules; special ranges; ICMP types.',
    component: lazy(() => import('./reference/QuickReference')),
  },
  {
    slug: 'protocols',
    title: 'How protocols work',
    group: 'Reference',
    release: 1,
    description: 'The OSI model, and click-through explainers of IPv4, IPv6, TCP, UDP, ICMP, IPsec and more.',
    keywords:
      'osi model layers learn explain encapsulation tcp handshake syn udp icmp ping traceroute ipv4 ipv6 arp neighbor discovery ndp gre ipsec esp ah ospf vrrp sctp 6in4 fragmentation mtu',
    component: lazy(() => import('./learn/HowProtocolsWork')),
  },
]

export const toolGroups: ToolGroup[] = ['Addresses', 'Troubleshoot', 'Azure design', 'Azure estate', 'Reference']

/** Each group owns one Ethernet pair colour (see index.css); Reference takes the white stripe. */
export const groupColor: Record<ToolGroup, string> = {
  Addresses: 'var(--pair-blue)',
  Troubleshoot: 'var(--pair-orange)',
  'Azure design': 'var(--pair-green)',
  'Azure estate': 'var(--pair-brown)',
  Reference: 'var(--pair-slate)',
}

/**
 * Old addresses of tools that were merged into others. Each keeps working: the old path goes to
 * the new one, with its query string (mapped by `params` when the new page names things
 * differently) and any state handed over.
 */
export interface ToolRedirect {
  from: string
  to: string
  /** Where the old URL goes and with which query string; left out, to `to` with the query as is. */
  map?: (old: URLSearchParams) => { to?: string; params: URLSearchParams }
}

/** The old query string with `mode` set, keeping the given parameters. */
function withMode(old: URLSearchParams, mode: string, keep: string[]): URLSearchParams {
  const p = new URLSearchParams({ mode })
  for (const k of keep) {
    const v = old.get(k)
    if (v !== null) p.set(k, v)
  }
  return p
}

export const redirects: ToolRedirect[] = [
  // Converters' two inputs are now the Subnet calculator's one.
  {
    from: 'convert',
    to: 'subnet',
    map: (old) => {
      const value = old.get('mask') ?? old.get('ip')
      return { params: new URLSearchParams(value ? { cidr: value } : {}) }
    },
  },
  {
    from: 'clean',
    to: 'lists',
    map: (old) => ({ params: withMode(old, old.get('out') === 'summarized' ? 'summarize' : 'clean', ['sep', 'bare']) }),
  },
  {
    from: 'summarize',
    to: 'lists',
    map: (old) => {
      const mode = old.get('mode') ?? 'summarize'
      // Range to CIDRs moved to the Subnet calculator, which reads a range in its one input.
      if (mode === 'range') return { to: 'subnet', params: new URLSearchParams({ cidr: old.get('range') ?? '10.0.0.10-10.0.0.100' }) }
      return { params: withMode(old, ['subtract', 'compare'].includes(mode) ? mode : 'summarize', []) }
    },
  },
  { from: 'overlap', to: 'lists', map: (old) => ({ params: withMode(old, 'overlap', ['q']) }) },
  // Workload sizing is a panel in the planner now; its inputs keep their names.
  {
    from: 'sizing',
    to: 'network-planner',
    map: (old) => {
      const p = new URLSearchParams(old)
      p.delete('w')
      return { params: new URLSearchParams([['rules', 'azure'], ['sizing', old.get('w') ?? 'aks-overlay'], ...p]) }
    },
  },
]

export const toolForPath = (pathname: string) => tools.find((t) => pathname === `/${t.slug}`)
