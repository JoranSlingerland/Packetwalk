import { tryParseCidr, tryParseIp } from '@/core/ip'

export interface QuickOpen {
  slug: string
  /** Short URL parameters for the tool; pasted lists go in `state` instead, never the URL. */
  params?: Record<string, string>
  state?: { text: string }
  /** What will happen, in the user's words. */
  label: string
}

const HOST = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\.?$/i

/** Guess which tool a pasted value belongs in. */
export function quickOpen(raw: string): QuickOpen | undefined {
  const text = raw.trim()
  if (!text) return undefined
  if (/[\s,;]/.test(text)) return { slug: 'clean', state: { text }, label: 'Clean up this list' }
  if (text.includes('/') && tryParseCidr(text)) return { slug: 'subnet', params: { cidr: text }, label: `Subnet facts for ${text}` }
  if (tryParseIp(text)) return { slug: 'what-is', params: { ip: text }, label: `What is ${text}?` }
  if (HOST.test(text)) return { slug: 'dns', params: { name: text }, label: `Trace ${text} in DNS` }
  return undefined
}
