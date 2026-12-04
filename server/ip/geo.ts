import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { open, type AsnResponse, type CityResponse, type Reader } from 'maxmind'
import type { CallRecord, GeoResult, ProviderStatus } from '../../src/core/online/api'

/**
 * Location and ASN from DB-IP Lite databases on disk (scripts/fetch-geo.mjs
 * puts them there). Nothing leaves the server.
 */
export class GeoDatabase {
  private city?: Reader<CityResponse>
  private asn?: Reader<AsnResponse>
  edition?: string

  static async open(dir: string): Promise<GeoDatabase> {
    const db = new GeoDatabase()
    const cityPath = join(dir, 'dbip-city-lite.mmdb')
    const asnPath = join(dir, 'dbip-asn-lite.mmdb')
    if (existsSync(cityPath)) db.city = await open<CityResponse>(cityPath)
    if (existsSync(asnPath)) db.asn = await open<AsnResponse>(asnPath)
    const editionFile = join(dir, 'EDITION')
    if (existsSync(editionFile)) db.edition = readFileSync(editionFile, 'utf8').trim().slice(0, 32)
    return db
  }

  status(): ProviderStatus {
    if (!this.city && !this.asn) return { id: 'geo', enabled: false, reason: 'No DB-IP database on the server (run scripts/fetch-geo.mjs)' }
    return { id: 'geo', enabled: true, version: this.edition }
  }

  lookup(ip: string, calls: CallRecord[]): GeoResult {
    const started = performance.now()
    if (!this.city && !this.asn) throw new Error('No geolocation database on the server')
    const c = this.city?.get(ip) ?? null
    const a = this.asn?.get(ip) ?? null
    calls.push({
      provider: 'geo',
      host: 'local',
      hostName: `DB-IP Lite ${this.edition ?? ''}`.trim(),
      protocol: 'local',
      sent: ip,
      ok: true,
      ms: Math.round(performance.now() - started),
    })
    return {
      country: c?.country ? { code: c.country.iso_code, name: c.country.names.en } : undefined,
      region: c?.subdivisions?.[0]?.names.en,
      city: c?.city?.names.en,
      continent: c?.continent?.names.en,
      location: c?.location ? { latitude: c.location.latitude, longitude: c.location.longitude } : undefined,
      asn: a ? { number: a.autonomous_system_number, organization: a.autonomous_system_organization } : undefined,
      database: `DB-IP Lite ${this.edition ?? ''}`.trim(),
    }
  }
}
