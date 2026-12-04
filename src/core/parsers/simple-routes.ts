import { parseCidrDetailed, tryParseIp } from '../ip'
import { normalizeNextHopType, type NextHopType, type Route } from '../model/route'
import type { ParseResult, ParseWarning } from './types'

/**
 * Hand-written or Linux-style route lists, one route per line:
 *
 *   10.0.0.0/8 10.100.1.4             prefix, next hop address
 *   10.66.0.0/16 None                 an Azure next hop type
 *   10.1.0.0/16 VirtualAppliance 10.100.1.4
 *   default via 192.168.1.1 dev eth0  `ip route` output
 *   blackhole 10.66.0.0/16
 *
 * Blank lines and lines starting with # are skipped.
 */

const DROP_WORDS = new Set(['blackhole', 'unreachable', 'prohibit', 'null0', 'drop', 'discard', 'none'])
// `ip route` keywords that carry a value we don't need.
const SKIP_WITH_VALUE = new Set(['dev', 'proto', 'scope', 'src', 'metric', 'table', 'mtu', 'onlink'])

function parsePrefixToken(token: string) {
  const t = token.toLowerCase() === 'default' ? '0.0.0.0/0' : token
  return parseCidrDetailed(t)
}

export function parseSimpleRoutes(text: string, originLabel = 'routes'): ParseResult<Route> {
  const items: Route[] = []
  const warnings: ParseWarning[] = []

  text.split(/\r?\n/).forEach((line, i) => {
    const row = i + 1
    const trimmed = line.replace(/#.*$/, '').trim()
    if (!trimmed) return

    const tokens = trimmed.split(/[\s,;]+/)
    let dropped = false
    if (DROP_WORDS.has(tokens[0]!.toLowerCase())) {
      dropped = true
      tokens.shift()
    }

    const prefixToken = tokens.shift()
    if (!prefixToken) return
    let parsed
    try {
      parsed = parsePrefixToken(prefixToken)
    } catch (e) {
      warnings.push({ row, message: (e as Error).message })
      return
    }
    if (parsed.hostBitsSet) warnings.push({ row, message: `${prefixToken} has host bits set` })

    let nextHopType: NextHopType | undefined = dropped ? 'None' : undefined
    let nextHopIp: string | undefined
    let device: string | undefined
    for (let t = 0; t < tokens.length; t++) {
      const tok = tokens[t]!
      const lower = tok.toLowerCase()
      if (SKIP_WITH_VALUE.has(lower)) {
        if (lower === 'dev') device = tokens[t + 1]
        t++
        continue
      }
      if (lower === 'via') continue
      if (DROP_WORDS.has(lower)) {
        nextHopType = 'None'
        continue
      }
      const asIp = tryParseIp(tok)
      if (asIp && !nextHopIp) {
        nextHopIp = tok
        continue
      }
      const asType = normalizeNextHopType(tok)
      if (asType !== 'Unknown' && !nextHopType) nextHopType = asType
    }

    // `ip route` without "via" is a directly connected network.
    if (!nextHopType) nextHopType = nextHopIp || device ? 'Gateway' : 'Unknown'
    if (nextHopType === 'Unknown') warnings.push({ row, message: `No next hop on "${trimmed}"` })

    items.push({
      prefix: parsed.cidr,
      prefixText: prefixToken.toLowerCase() === 'default' ? '0.0.0.0/0' : prefixToken,
      nextHopType,
      nextHopIp,
      source: 'User',
      state: 'Active',
      name: device && !nextHopIp ? `connected (dev ${device})` : undefined,
      origin: `${originLabel} line ${row}`,
    })
  })

  return { items, warnings }
}
