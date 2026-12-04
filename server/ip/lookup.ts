import { classifyIp, formatIp, toReverseDns, tryParseIp } from '../../src/core/ip'
import { IP_PROVIDERS, type CallRecord, type IpResponse, type ProviderId, type ProviderResult } from '../../src/core/online/api'
import type { DelegationCache } from '../dns/resolver'
import { Resolver } from '../dns/resolver'
import { InputError, stepsToCalls } from '../dns/trace'
import type { DnsTransport } from '../dns/transport'
import { abuseIpdbLookup } from './abuseipdb'
import type { CloudRanges } from './cloud'
import { dnsblLookup } from './dnsbl'
import type { GeoDatabase } from './geo'
import { rdapLookup } from './rdap'

export interface IpLookupDeps {
  transport: DnsTransport
  /** Shared across requests, so reverse and blocklist lookups skip the root after the first time. */
  cache: DelegationCache
  geo: GeoDatabase
  /** Shared across requests: the range lists are downloaded once and reused. */
  cloud: CloudRanges
  abuseIpdbKey?: string
  enabled: Set<ProviderId>
}

async function settle<T>(fn: () => Promise<T> | T): Promise<ProviderResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export function parseIpRequest(rawIp: unknown, rawProviders: unknown): { ip: string; providers: ProviderId[] } {
  const addr = typeof rawIp === 'string' ? tryParseIp(rawIp.trim()) : undefined
  if (!addr) throw new InputError('Expected an IPv4 or IPv6 address')
  if (classifyIp(addr).category !== 'public') throw new InputError('Only public addresses can be looked up online')
  if (!Array.isArray(rawProviders)) throw new InputError('Expected a list of providers')
  const providers = IP_PROVIDERS.filter((p) => rawProviders.includes(p))
  return { ip: formatIp(addr), providers }
}

/** Runs only the providers the user ticked and the server has enabled. */
export async function ipLookup(ip: string, providers: ProviderId[], deps: IpLookupDeps): Promise<IpResponse> {
  const addr = tryParseIp(ip)!
  const wanted = (p: ProviderId) => providers.includes(p) && deps.enabled.has(p)
  const calls: Record<string, CallRecord[]> = Object.fromEntries(IP_PROVIDERS.map((p) => [p, []]))

  const [geo, cloud, ptr, rdap, dnsbl, abuseipdb] = await Promise.all([
    wanted('geo') ? settle(() => deps.geo.lookup(ip, calls.geo!)) : undefined,
    wanted('cloud') ? settle(() => deps.cloud.lookup(addr, calls.cloud!)) : undefined,
    wanted('ptr')
      ? settle(async () => {
          const resolver = new Resolver(deps.transport, deps.cache, { maxQueries: 30, timeMs: 10_000 })
          const r = await resolver.resolve(toReverseDns(addr), 'PTR')
          calls.ptr!.push(...stepsToCalls(resolver.steps, 'ptr'))
          if (r.status === 'error') throw new Error(r.error)
          return r.answers.map((a) => a.data)
        })
      : undefined,
    wanted('rdap') ? settle(() => rdapLookup(ip, calls.rdap!)) : undefined,
    wanted('dnsbl') ? settle(() => dnsblLookup(addr, deps.transport, deps.cache, calls.dnsbl!)) : undefined,
    wanted('abuseipdb') && deps.abuseIpdbKey ? settle(() => abuseIpdbLookup(ip, deps.abuseIpdbKey!, calls.abuseipdb!)) : undefined,
  ])
  return { ip, geo, cloud, ptr, rdap, dnsbl, abuseipdb, calls: IP_PROVIDERS.flatMap((p) => calls[p]!) }
}
