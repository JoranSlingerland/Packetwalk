import { IP_PROVIDERS, type ProviderId, type ProviderStatus, type StatusResponse } from '../src/core/online/api'
import type { Config } from './config'
import { DelegationCache } from './dns/resolver'
import { NetworkTransport, type DnsTransport } from './dns/transport'
import { CloudRanges } from './ip/cloud'
import { GeoDatabase } from './ip/geo'

/** The long-lived objects the routes share. */
export interface Services {
  transport: DnsTransport
  /** Shared across requests, so reverse and blocklist lookups skip the root after the first time. */
  cache: DelegationCache
  geo: GeoDatabase
  /** The range lists are downloaded once and reused. */
  cloud: CloudRanges
  abuseIpdbKey?: string
  /** Which lookups are on, with the data and caches behind them as they are right now. */
  status: () => StatusResponse
  /** Providers this server will run. */
  enabled: Set<ProviderId>
}

interface StatusSources {
  geo: Pick<GeoDatabase, 'status'>
  cloud?: Pick<CloudRanges, 'status'>
  cache?: Pick<DelegationCache, 'size'>
}

const DNS_BACKED: ProviderId[] = ['dns', 'ptr', 'dnsbl']

export function providerStatus(config: Pick<Config, 'disabled' | 'abuseIpdbKey'>, { geo, cloud, cache }: StatusSources): StatusResponse {
  const off = (id: ProviderId, reason: string): ProviderStatus => ({ id, enabled: false, reason })
  const providers = (['dns', ...IP_PROVIDERS, 'tls', 'ports'] as ProviderId[]).map((id) => {
    if (config.disabled.has(id)) return off(id, 'Turned off on this server')
    if (id === 'geo') return geo.status()
    if (id === 'abuseipdb' && !config.abuseIpdbKey) return off(id, 'No ABUSEIPDB_API_KEY set on the server')
    if (id === 'cloud' && cloud) return { id, enabled: true, ...cloud.status() }
    // A full DNS trace always starts at the root; reverse DNS and blocklists reuse what earlier lookups learnt.
    if (id !== 'dns' && DNS_BACKED.includes(id) && cache) return { id, enabled: true, cachedZones: cache.size }
    return { id, enabled: true }
  })
  return { providers }
}

export async function createServices(config: Config): Promise<Services> {
  const geo = await GeoDatabase.open(config.geoDbDir)
  const cloud = new CloudRanges()
  const cache = new DelegationCache()
  const status = () => providerStatus(config, { geo, cloud, cache })
  return {
    transport: new NetworkTransport(),
    cache,
    geo,
    cloud,
    abuseIpdbKey: config.abuseIpdbKey,
    status,
    // Fixed at start-up: what is on depends only on the settings and the geo files.
    enabled: new Set(
      status()
        .providers.filter((p) => p.enabled)
        .map((p) => p.id),
    ),
  }
}
