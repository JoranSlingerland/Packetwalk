import { z } from 'zod'
import { classifyIp, formatIp, toReverseDns, tryParseIp } from '../src/core/ip'
import { DNS_TYPES, IP_PROVIDERS, MAX_PORTS_PER_CHECK, type DnsType } from '../src/core/online/api'
import { normalizeName } from './dns/resolver'

const LABEL = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/

/** A host name we are willing to look up; an IP address becomes its PTR name. */
export const traceRequest = z
  .object({
    name: z.string({ error: 'Expected a name and a record type' }),
    type: z.string({ error: 'Expected a name and a record type' }),
  })
  .transform((q, ctx): { name: string; type: DnsType } => {
    const fail = (message: string) => {
      ctx.issues.push({ code: 'custom', message, input: q })
      return z.NEVER
    }
    const type = q.type.toUpperCase() as DnsType
    if (!DNS_TYPES.includes(type)) return fail(`Unsupported record type ${q.type}`)
    const addr = tryParseIp(q.name.trim())
    if (addr) return { name: toReverseDns(addr), type: 'PTR' }
    const name = normalizeName(q.name)
    if (name.length === 0 || name.length > 253) return fail('A name is 1 to 253 characters long')
    const bad = name.split('.').find((l) => !LABEL.test(l))
    if (bad !== undefined) return fail(`"${bad}" is not a valid DNS label`)
    return { name, type }
  })

/** A public address, and the lookups to run on it (unknown ids are dropped, display order kept). */
export const ipRequest = z.object({
  ip: z.string({ error: 'Expected an IPv4 or IPv6 address' }).transform((raw, ctx) => {
    const addr = tryParseIp(raw.trim())
    if (!addr) ctx.issues.push({ code: 'custom', message: 'Expected an IPv4 or IPv6 address', input: raw })
    else if (classifyIp(addr).category !== 'public') ctx.issues.push({ code: 'custom', message: 'Only public addresses can be looked up online', input: raw })
    else return formatIp(addr)
    return z.NEVER
  }),
  providers: z.array(z.string(), { error: 'Expected a list of providers' }).transform((list) => IP_PROVIDERS.filter((p) => list.includes(p))),
})

/** A host name, or a public address (brackets around IPv6 allowed). */
const targetHost = z.string({ error: 'Expected a host name or address' }).transform((raw, ctx) => {
  const addr = tryParseIp(raw.trim().replace(/^\[|\]$/g, ''))
  if (addr) {
    if (classifyIp(addr).category === 'public') return formatIp(addr)
    ctx.issues.push({ code: 'custom', message: 'Only public addresses can be checked from the internet', input: raw })
    return z.NEVER
  }
  const name = normalizeName(raw)
  if (name.length === 0 || name.length > 253 || !name.includes('.') || name.split('.').some((l) => !LABEL.test(l))) {
    ctx.issues.push({ code: 'custom', message: 'Expected a host name like www.example.com, or a public address', input: raw })
    return z.NEVER
  }
  return name
})

const port = z
  .number({ error: 'Expected a port number' })
  .int('Expected a port number')
  .min(1, 'Ports run from 1 to 65535')
  .max(65535, 'Ports run from 1 to 65535')

/** A host name or public address, and a TCP port. */
export const tlsRequest = z.object({
  host: targetHost,
  port,
})

/** A host and up to MAX_PORTS_PER_CHECK distinct TCP ports, sorted. */
export const portsRequest = z.object({
  host: targetHost,
  ports: z
    .array(port, { error: 'Expected a list of ports' })
    .min(1, 'List at least one port')
    .transform((list) => [...new Set(list)].sort((a, b) => a - b))
    .refine((list) => list.length <= MAX_PORTS_PER_CHECK, `At most ${MAX_PORTS_PER_CHECK} ports per check`),
})
