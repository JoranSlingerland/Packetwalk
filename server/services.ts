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
  status: StatusResponse
  /** Providers this server will run. */
  enabled: Set<ProviderId>
}

export function providerStatus(config: Pick<Config, 'disabled' | 'abuseIpdbKey'>, geo: Pick<GeoDatabase, 'status'>): StatusResponse {
  const off = (id: ProviderId, reason: string): ProviderStatus => ({ id, enabled: false, reason })
  const providers = (['dns', ...IP_PROVIDERS] as ProviderId[]).map((id) => {
    if (config.disabled.has(id)) return off(id, 'Turned off on this server')
    if (id === 'geo') return geo.status()
    if (id === 'abuseipdb' && !config.abuseIpdbKey) return off(id, 'No ABUSEIPDB_API_KEY set on the server')
    return { id, enabled: true }
  })
  return { providers }
}

export async function createServices(config: Config): Promise<Services> {
  const geo = await GeoDatabase.open(config.geoDbDir)
  const status = providerStatus(config, geo)
  return {
    transport: new NetworkTransport(),
    cache: new DelegationCache(),
    geo,
    cloud: new CloudRanges(),
    abuseIpdbKey: config.abuseIpdbKey,
    status,
    enabled: new Set(status.providers.filter((p) => p.enabled).map((p) => p.id)),
  }
}
