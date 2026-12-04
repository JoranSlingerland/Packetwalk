import { containsIp, type IpAddress } from '../ip'
import type { Route, RouteSource } from '../model/route'

const SOURCE_RANK: Record<RouteSource, number> = {
  User: 0,
  VirtualNetworkGateway: 1,
  Default: 2,
  Unknown: 3,
}

export interface RouteCandidate {
  route: Route
  /** Why this route did not win, or undefined for the winner. */
  lostBecause?: string
}

export interface RouteLookupResult {
  destination: IpAddress
  winner?: Route
  /** Every route containing the destination, best first, with the reason each loser lost. */
  candidates: RouteCandidate[]
  /** One-line verdict for display. */
  explanation: string
}

const sourceLabel = (s: RouteSource) =>
  s === 'VirtualNetworkGateway' ? 'BGP (virtual network gateway)' : s === 'User' ? 'user-defined' : s.toLowerCase()

/**
 * Azure route selection: longest prefix wins; on an equal prefix, user-defined
 * beats BGP beats default. Routes marked Invalid never win.
 */
export function lookupRoute(routes: readonly Route[], destination: IpAddress): RouteLookupResult {
  const matching = routes.filter((r) => containsIp(r.prefix, destination))

  const ordered = [...matching].sort((a, b) => {
    if (a.state !== b.state) return a.state === 'Active' ? -1 : 1
    if (a.prefix.prefix !== b.prefix.prefix) return b.prefix.prefix - a.prefix.prefix
    return SOURCE_RANK[a.source] - SOURCE_RANK[b.source]
  })

  const winner = ordered[0]?.state === 'Active' ? ordered[0] : undefined

  const candidates: RouteCandidate[] = ordered.map((route) => {
    if (route === winner) return { route }
    if (route.state === 'Invalid') return { route, lostBecause: 'marked Invalid (overridden in Azure)' }
    if (!winner) return { route, lostBecause: 'no active route' }
    if (route.prefix.prefix < winner.prefix.prefix) {
      return { route, lostBecause: `less specific (/${route.prefix.prefix} vs /${winner.prefix.prefix})` }
    }
    if (SOURCE_RANK[route.source] > SOURCE_RANK[winner.source]) {
      return {
        route,
        lostBecause: `same prefix length; ${sourceLabel(winner.source)} beats ${sourceLabel(route.source)}`,
      }
    }
    return { route, lostBecause: 'duplicate of the winning route' }
  })

  let explanation: string
  if (!winner) {
    explanation = matching.length === 0 ? 'No route contains this destination: traffic is dropped.' : 'Only invalid routes match: traffic is dropped.'
  } else {
    const hop = winner.nextHopIp ? `${winner.nextHopType} ${winner.nextHopIp}` : winner.nextHopType
    const drop = winner.nextHopType === 'None' ? ' Next hop None: traffic is dropped.' : ''
    explanation = `${winner.prefixText} (${sourceLabel(winner.source)}) via ${hop}, the longest active match.${drop}`
  }

  return { destination, winner, candidates, explanation }
}
