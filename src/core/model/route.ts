import type { Cidr } from '../ip'

/** Azure next hop types, in API spelling. Portal display names are normalized to these. */
export type NextHopType =
  | 'VnetLocal'
  | 'VNetPeering'
  | 'VirtualNetworkGateway'
  | 'VirtualAppliance'
  | 'Internet'
  | 'VirtualNetworkServiceEndpoint'
  | 'None'
  /** A plain next-hop address, from route lists that aren't Azure's. */
  | 'Gateway'
  | 'Unknown'

/** Where a route came from. On equal prefix length Azure prefers User, then BGP, then Default. */
export type RouteSource = 'User' | 'VirtualNetworkGateway' | 'Default' | 'Unknown'

export type RouteState = 'Active' | 'Invalid'

export interface Route {
  prefix: Cidr
  /** The prefix as written in the source, for display. */
  prefixText: string
  nextHopType: NextHopType
  nextHopIp?: string
  source: RouteSource
  state: RouteState
  /** UDR name, when the route came from a route table. */
  name?: string
  /** Free-form origin for explanations, e.g. "rt-spoke1 / default-to-fw" or "input.csv row 4". */
  origin?: string
}

const NEXT_HOP_ALIASES: Record<string, NextHopType> = {
  vnetlocal: 'VnetLocal',
  virtualnetwork: 'VnetLocal',
  vnetpeering: 'VNetPeering',
  virtualnetworkpeering: 'VNetPeering',
  globalvnetpeering: 'VNetPeering',
  virtualnetworkgateway: 'VirtualNetworkGateway',
  virtualappliance: 'VirtualAppliance',
  internet: 'Internet',
  virtualnetworkserviceendpoint: 'VirtualNetworkServiceEndpoint',
  none: 'None',
}

const SOURCE_ALIASES: Record<string, RouteSource> = {
  user: 'User',
  default: 'Default',
  virtualnetworkgateway: 'VirtualNetworkGateway',
  bgp: 'VirtualNetworkGateway',
}

const squash = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '')

export function normalizeNextHopType(text: string): NextHopType {
  return NEXT_HOP_ALIASES[squash(text)] ?? 'Unknown'
}

export function normalizeRouteSource(text: string): RouteSource {
  return SOURCE_ALIASES[squash(text)] ?? 'Unknown'
}

export function normalizeRouteState(text: string | undefined): RouteState {
  return text !== undefined && squash(text) === 'invalid' ? 'Invalid' : 'Active'
}
