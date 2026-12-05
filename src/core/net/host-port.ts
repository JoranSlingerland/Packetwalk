/**
 * A host and port out of what people paste: "example.com", "example.com:8443",
 * "https://example.com/path", "[2001:db8::1]:443" or a bare IPv6 address.
 */
export function parseHostPort(raw: string, defaultPort = 443): { host: string; port: number } | undefined {
  let s = raw.trim()
  if (!s) return undefined
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s)
  const schemePort: Record<string, number> = { https: 443, wss: 443, ldaps: 636, imaps: 993, pop3s: 995, smtps: 465, ftps: 990 }
  let port = scheme ? (schemePort[scheme[1]!.toLowerCase()] ?? defaultPort) : defaultPort
  if (scheme) s = s.slice(scheme[0].length)
  s = s.replace(/[/?#].*$/, '').replace(/^[^@]*@/, '')
  let host = s
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(s)
  if (bracketed) {
    host = bracketed[1]!
    if (bracketed[2]) port = Number(bracketed[2])
  } else if ((s.match(/:/g) ?? []).length === 1) {
    const [h, p] = s.split(':')
    host = h!
    if (!/^\d{1,5}$/.test(p!)) return undefined
    port = Number(p)
  }
  if (!host || port < 1 || port > 65535) return undefined
  return { host, port }
}
