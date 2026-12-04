import type { IpAddress } from '../../src/core/ip'
import { toReverseDns } from '../../src/core/ip'
import type { CallRecord, DnsblResult } from '../../src/core/online/api'
import { stepsToCalls } from '../dns/trace'
import type { DelegationCache } from '../dns/resolver'
import { Resolver } from '../dns/resolver'
import type { DnsTransport } from '../dns/transport'

interface Blocklist {
  name: string
  zone: string
  ipv6: boolean
  codes: Record<string, string>
  /** Codes that describe what kind of range it is, not abuse. */
  policyCodes?: string[]
}

// Return codes from https://www.spamhaus.org/faqs/dnsbl-usage/ and https://www.spamcop.net/fom-serve/cache/291.html
export const BLOCKLISTS: Blocklist[] = [
  {
    name: 'Spamhaus ZEN',
    zone: 'zen.spamhaus.org',
    ipv6: true,
    codes: {
      '127.0.0.2': 'SBL: known spam source or operation',
      '127.0.0.3': 'SBL CSS: snowshoe spam',
      '127.0.0.4': 'XBL: exploited or infected host',
      '127.0.0.5': 'XBL: exploited or infected host',
      '127.0.0.6': 'XBL: exploited or infected host',
      '127.0.0.7': 'XBL: exploited or infected host',
      '127.0.0.9': 'DROP: hijacked or criminal network',
      '127.0.0.10': 'PBL: end-user range that should not send mail directly (ISP policy, not abuse)',
      '127.0.0.11': 'PBL: end-user range that should not send mail directly (Spamhaus policy, not abuse)',
    },
    policyCodes: ['127.0.0.10', '127.0.0.11'],
  },
  { name: 'SpamCop', zone: 'bl.spamcop.net', ipv6: false, codes: { '127.0.0.2': 'Reported as a spam source by SpamCop users' } },
]

// Codes a list returns when it refuses the query rather than listing the address.
const REFUSALS: Record<string, string> = {
  '127.255.255.252': 'the list rejected the query name',
  '127.255.255.254': 'the list refuses queries from this network or resolver',
  '127.255.255.255': 'too many queries from this server; the list stopped answering',
}

export async function dnsblLookup(addr: IpAddress, transport: DnsTransport, cache: DelegationCache, calls: CallRecord[]): Promise<DnsblResult[]> {
  const reversed = toReverseDns(addr).replace(/\.(in-addr|ip6)\.arpa$/, '')
  return Promise.all(
    BLOCKLISTS.filter((l) => addr.version === 4 || l.ipv6).map(async (list): Promise<DnsblResult> => {
      const resolver = new Resolver(transport, cache, { maxQueries: 25, timeMs: 10_000 })
      const r = await resolver.resolve(`${reversed}.${list.zone}`, 'A')
      calls.push(...stepsToCalls(resolver.steps, 'dnsbl'))
      const base = { list: list.name, zone: list.zone }
      if (r.status === 'nxdomain' || r.status === 'nodata') return { ...base, listed: false, codes: [] }
      if (r.status === 'error') return { ...base, listed: false, codes: [], error: r.error }
      const codes = r.answers.map((a) => a.data)
      const refusal = codes.find((c) => REFUSALS[c])
      if (refusal) return { ...base, listed: false, codes: [], error: `Not checked: ${REFUSALS[refusal]}` }
      return {
        ...base,
        listed: true,
        codes: codes.map((code) => ({ code, meaning: list.codes[code] ?? 'Listed', policy: !!list.policyCodes?.includes(code) })),
      }
    }),
  )
}
