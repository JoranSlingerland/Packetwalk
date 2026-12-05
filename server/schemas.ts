import { z } from 'zod'
import { classifyIp, formatIp, toReverseDns, tryParseIp } from '../src/core/ip'
import { DNS_TYPES, IP_PROVIDERS, type DnsType } from '../src/core/online/api'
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
  providers: z.array(z.unknown(), { error: 'Expected a list of providers' }).transform((list) => IP_PROVIDERS.filter((p) => list.includes(p))),
})
