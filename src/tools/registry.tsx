import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

export type ToolGroup = 'Basics' | 'Online lookups' | 'Azure planning' | 'Azure analysis'

export interface ToolDef {
  /** URL path segment; one URL per tool. */
  slug: string
  title: string
  description: string
  group: ToolGroup
  /** Release the tool lands in, from the build plan. */
  release: 1 | 2 | 3 | 4
  /** Other words the command palette finds it by, such as the names of tools it replaced. */
  keywords?: string
  /** Absent until the tool is built; the page then shows a placeholder. */
  component?: LazyExoticComponent<ComponentType>
}

export const tools: ToolDef[] = [
  // v1: the basics
  {
    slug: 'subnet',
    title: 'Subnet calculator',
    group: 'Basics',
    release: 1,
    description: 'Network, broadcast, usable range, mask, wildcard and host count.',
    component: lazy(() => import('./subnet/SubnetCalculator')),
  },
  {
    slug: 'network-planner',
    title: 'Network planner',
    group: 'Basics',
    release: 2,
    description: 'Plan networks and subnets as text or with controls: host counts, supernets, hub and spokes, Azure rules.',
    keywords: 'vlsm subnetting split equal vnet planner hub spoke designer supernet bicep cli',
    component: lazy(() => import('./planner/NetworkPlanner')),
  },
  {
    slug: 'summarize',
    title: 'Summarize and set operations',
    group: 'Basics',
    release: 1,
    description: 'Merge into the fewest CIDRs, range to CIDRs, subtract to find free space.',
    component: lazy(() => import('./summarize/Summarize')),
  },
  {
    slug: 'overlap',
    title: 'Contains and overlap',
    group: 'Basics',
    release: 1,
    description: 'Is an IP in a range; which prefixes in a list overlap.',
    component: lazy(() => import('./overlap/Overlap')),
  },
  {
    slug: 'convert',
    title: 'Converters',
    group: 'Basics',
    release: 1,
    description: 'Mask, CIDR and wildcard; binary view; IPv6 expand and compress.',
    component: lazy(() => import('./convert/Converters')),
  },
  {
    slug: 'clean',
    title: 'IP list cleaner',
    group: 'Basics',
    release: 1,
    description: 'Paste a messy list: sort, dedupe, validate, summarize.',
    component: lazy(() => import('./clean/ListCleaner')),
  },
  {
    slug: 'what-is',
    title: 'What is this IP?',
    group: 'Basics',
    release: 1,
    description: 'RFC 1918, CGNAT, link-local, documentation ranges, Azure special IPs.',
    component: lazy(() => import('./what-is/WhatIsThisIp')),
  },
  {
    slug: 'route-lookup',
    title: 'Route lookup',
    group: 'Basics',
    release: 1,
    description: 'Longest-prefix match across route tables, including Azure effective routes.',
    component: lazy(() => import('./route-lookup/RouteLookup')),
  },
  {
    slug: 'certificates',
    title: 'Certificates',
    group: 'Basics',
    release: 1,
    description: 'Decode certificates, chains, requests and keys; read the certificate a site serves.',
    component: lazy(() => import('./certs/Certificates')),
  },
  {
    slug: 'reference',
    title: 'Quick reference',
    group: 'Basics',
    release: 1,
    description: 'Ports and protocols; MTU and MSS; subnet sizes; Azure subnet rules; special ranges; ICMP types.',
    component: lazy(() => import('./reference/QuickReference')),
  },
  {
    slug: 'protocols',
    title: 'How protocols work',
    group: 'Basics',
    release: 1,
    description: 'The OSI model, and click-through explainers of IPv4, IPv6, TCP, UDP, ICMP, IPsec and more.',
    keywords:
      'osi model layers learn explain encapsulation tcp handshake syn udp icmp ping traceroute ipv4 ipv6 arp neighbor discovery ndp gre ipsec esp ah ospf vrrp sctp 6in4 fragmentation mtu',
    component: lazy(() => import('./learn/HowProtocolsWork')),
  },

  // Optional: needs the lookup server and the user's opt-in
  {
    slug: 'dns',
    title: 'DNS trace',
    group: 'Online lookups',
    release: 1,
    description: 'Resolve a name from the root down: every referral and CNAME step.',
    component: lazy(() => import('./dns/DnsTrace')),
  },
  {
    slug: 'port-check',
    title: 'Port checker',
    group: 'Online lookups',
    release: 1,
    description: 'Is a TCP port reachable from the internet: open, closed or filtered.',
    component: lazy(() => import('./ports/PortChecker')),
  },

  // v2: Azure planning
  {
    slug: 'sizing',
    title: 'Workload sizing',
    group: 'Azure planning',
    release: 2,
    description: 'Subnet size for AKS and other delegated subnets.',
    component: lazy(() => import('./sizing/WorkloadSizing')),
  },
  {
    slug: 'private-endpoints',
    title: 'Private endpoint helper',
    group: 'Azure planning',
    release: 2,
    description: 'Privatelink DNS zone and sub-resource per service.',
    component: lazy(() => import('./private-endpoints/PrivateEndpoints')),
  },

  // v3 and v4: imports and analysis
  {
    slug: 'queries',
    title: 'Resource Graph queries',
    group: 'Azure analysis',
    release: 3,
    description: 'KQL to export VNets, peerings, NSGs, routes, NICs, private endpoints, gateways and firewalls.',
    keywords: 'kql arg resource graph export import az graph query',
    component: lazy(() => import('./queries/QueryLibrary')),
  },
  {
    slug: 'imports',
    title: 'Imports',
    group: 'Azure analysis',
    release: 3,
    description: 'Drop in Resource Graph results; they stay in this browser.',
    keywords: 'import drop upload csv json resource graph results forget',
    component: lazy(() => import('./imports/Imports')),
  },
  {
    slug: 'checks',
    title: 'Estate checks',
    group: 'Azure analysis',
    release: 3,
    description: 'Findings from the imported Azure config: address overlaps, peering problems and more.',
    keywords: 'lint linter overlap peering findings audit estate udr',
    component: lazy(() => import('./checks/EstateChecks')),
  },
  {
    slug: 'service-tags',
    title: 'Service tag lookup',
    group: 'Azure analysis',
    release: 3,
    description: 'Which tags contain an IP, which prefixes a tag holds.',
    keywords: 'service tag azure ip range prefix servicetags microsoft',
    component: lazy(() => import('./service-tags/ServiceTags')),
  },
  {
    slug: 'nsg',
    title: 'NSG evaluator',
    group: 'Azure analysis',
    release: 4,
    description: 'Which rule allows or denies a flow, and why.',
    keywords: 'nsg network security group rule flow allow deny evaluate',
    component: lazy(() => import('./nsg/NsgEvaluator')),
  },
  {
    slug: 'topology',
    title: 'Topology',
    group: 'Azure analysis',
    release: 4,
    description: 'VNets and peerings, with mismatched peering flags highlighted.',
    keywords: 'topology diagram map peering hub spoke vnet vwan',
    component: lazy(() => import('./topology/Topology')),
  },
]

export const toolGroups: ToolGroup[] = ['Basics', 'Online lookups', 'Azure planning', 'Azure analysis']

/** Each group owns one Ethernet pair colour (see index.css). */
export const groupColor: Record<ToolGroup, string> = {
  Basics: 'var(--pair-blue)',
  'Online lookups': 'var(--pair-orange)',
  'Azure planning': 'var(--pair-green)',
  'Azure analysis': 'var(--pair-brown)',
}

export const toolForPath = (pathname: string) => tools.find((t) => pathname === `/${t.slug}`)
