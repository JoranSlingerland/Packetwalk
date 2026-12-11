import { parseRange, tryParseCidr, tryParseIp } from '@/core/ip'
import { findPorts, parsePortQuery } from '@/core/net/ports'

export interface QuickOpen {
  slug: string
  /** Short URL parameters for the tool; pasted lists go in `state` instead, never the URL. */
  params?: Record<string, string>
  state?: { text: string }
  /** What will happen, in the user's words. */
  label: string
  /** Sends something to the lookup server, if online lookups are on. */
  online?: boolean
}

const MY_IP = /^(what('?s| is)\s+)?my\s*ip\??$|^whoami$/i

export const HOST = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\.?$/i

/**
 * Everything Packetwalk can do with a pasted value, best fit first. Online
 * actions carry `run=1` or `lookup=1`: the page starts the lookup itself, but
 * only if the user has turned online lookups on.
 */
export function quickActions(raw: string): QuickOpen[] {
  const text = raw.trim()
  if (!text) return []
  if (MY_IP.test(text))
    return [{ slug: 'what-is', params: { me: '1' }, label: 'What is my IP? Ask the lookup server which address you come from', online: true }]
  const port = parsePortQuery(text)
  if (port !== undefined) {
    const services = findPorts(text, 3)
      .map((p) => p.service)
      .join(', ')
    return [{ slug: 'reference', params: { port: String(port) }, label: services ? `Port ${port}: ${services}` : `Port ${port} in the port list` }]
  }
  // Pasted PEM goes to the decoder as page state, never the URL: it may hold a private key.
  if (/-----BEGIN [A-Z0-9 ]+-----/.test(text)) return [{ slug: 'certificates', state: { text }, label: 'Decode these certificates or keys (in this browser)' }]
  if (isRange(text)) return [{ slug: 'subnet', params: { cidr: text.replace(/\s+/g, '') }, label: `Prefixes that cover ${text}` }]
  if (/[\s,;]/.test(text)) return [{ slug: 'lists', state: { text }, label: 'Clean up this list' }]
  if (text.includes('/') && tryParseCidr(text)) {
    return [
      { slug: 'subnet', params: { cidr: text }, label: `Subnet facts for ${text}` },
      { slug: 'network-planner', params: { plan: `${text}\n` }, label: `Plan subnets in ${text}` },
    ]
  }
  if (tryParseIp(text)) {
    return [
      { slug: 'what-is', params: { ip: text }, label: `What is ${text}?` },
      { slug: 'what-is', params: { ip: text, lookup: '1' }, label: `Look up ${text} online: location, cloud, owner, reputation`, online: true },
      { slug: 'dns', params: { name: text, run: '1' }, label: `Reverse DNS (PTR) for ${text}`, online: true },
    ]
  }
  if (HOST.test(text)) {
    const name = text.replace(/\.$/, '')
    return [
      { slug: 'dns', params: { name, run: '1' }, label: `Trace ${name} in DNS (A)`, online: true },
      { slug: 'dns', params: { name, type: 'AAAA', run: '1' }, label: `Trace ${name} in DNS (AAAA)`, online: true },
      { slug: 'dns', params: { name, type: 'MX', run: '1' }, label: `Mail servers for ${name} (MX)`, online: true },
      { slug: 'certificates', params: { mode: 'site', host: name, run: '1' }, label: `Read the TLS certificate ${name} serves`, online: true },
    ]
  }
  return []
}

function isRange(text: string): boolean {
  try {
    parseRange(text)
    return true
  } catch {
    return false
  }
}

/** The best fit for a pasted value. */
export const quickOpen = (raw: string): QuickOpen | undefined => quickActions(raw)[0]

export const quickOpenHref = (q: Pick<QuickOpen, 'slug' | 'params'>) => `/${q.slug}${q.params ? `?${new URLSearchParams(q.params)}` : ''}`
