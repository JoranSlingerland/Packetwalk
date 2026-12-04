import type { CallRecord, RdapResult } from '../../src/core/online/api'
import { recordedFetch } from '../calls'

interface RdapEntity {
  roles?: string[]
  vcardArray?: [string, [string, unknown, string, unknown][]]
  entities?: RdapEntity[]
}

interface RdapNetwork {
  handle?: string
  name?: string
  type?: string
  startAddress?: string
  endAddress?: string
  country?: string
  cidr0_cidrs?: { v4prefix?: string; v6prefix?: string; length: number }[]
  events?: { eventAction: string; eventDate: string }[]
  entities?: RdapEntity[]
}

function vcard(e: RdapEntity, field: string): string[] {
  return (e.vcardArray?.[1] ?? []).filter((p) => p[0] === field).map((p) => String(p[3]))
}

function walk(entities: RdapEntity[] = [], out: RdapEntity[] = []): RdapEntity[] {
  for (const e of entities) {
    out.push(e)
    walk(e.entities, out)
  }
  return out
}

export function parseRdap(n: RdapNetwork, source: string): RdapResult {
  const all = walk(n.entities)
  const withRole = (role: string) => all.filter((e) => e.roles?.includes(role))
  const event = (action: string) => n.events?.find((e) => e.eventAction === action)?.eventDate
  return {
    source,
    handle: n.handle,
    name: n.name,
    type: n.type,
    range: n.startAddress && n.endAddress ? `${n.startAddress} – ${n.endAddress}` : undefined,
    cidrs: (n.cidr0_cidrs ?? []).map((c) => `${c.v4prefix ?? c.v6prefix}/${c.length}`),
    country: n.country,
    registrant: withRole('registrant').flatMap((e) => vcard(e, 'fn'))[0],
    abuseEmails: [...new Set(withRole('abuse').flatMap((e) => vcard(e, 'email')))],
    registered: event('registration'),
    lastChanged: event('last changed'),
  }
}

/** ip must already be validated and formatted (digits, hex, dots and colons only): rdap.org rejects encoded colons. */
export async function rdapLookup(ip: string, calls: CallRecord[]): Promise<RdapResult> {
  if (!/^[0-9a-f.:]+$/i.test(ip)) throw new Error('Not a formatted IP address')
  const json = (await recordedFetch(calls, 'rdap', `https://rdap.org/ip/${ip}`, ip, { headers: { Accept: 'application/rdap+json' } })) as RdapNetwork
  const source = calls.filter((c) => c.provider === 'rdap').at(-1)?.host ?? 'rdap.org'
  return parseRdap(json, source)
}
