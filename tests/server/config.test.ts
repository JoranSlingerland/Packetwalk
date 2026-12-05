import { describe, expect, it } from 'vitest'
import { loadConfig } from '../../server/config'

describe('loadConfig', () => {
  it('uses defaults, and treats empty values as unset', () => {
    expect(loadConfig({})).toEqual({
      port: 8787,
      geoDbDir: 'server-data',
      abuseIpdbKey: undefined,
      rateLimitPerMinute: 30,
      portChecksPerMinute: 5,
      disabled: new Set(),
    })
    expect(loadConfig({ ABUSEIPDB_API_KEY: '', DISABLED_PROVIDERS: '', RATE_LIMIT_PER_MINUTE: '' }).rateLimitPerMinute).toBe(30)
  })

  it('reads the settings', () => {
    const c = loadConfig({ PORT: '9000', ABUSEIPDB_API_KEY: 'k', RATE_LIMIT_PER_MINUTE: '5', DISABLED_PROVIDERS: ' rdap, dnsbl ,' })
    expect(c).toMatchObject({ port: 9000, abuseIpdbKey: 'k', rateLimitPerMinute: 5, disabled: new Set(['rdap', 'dnsbl']) })
  })

  it('stops on bad values', () => {
    expect(() => loadConfig({ PORT: 'eighty' })).toThrow(/PORT/)
    expect(() => loadConfig({ RATE_LIMIT_PER_MINUTE: '0' })).toThrow(/RATE_LIMIT_PER_MINUTE/)
    expect(() => loadConfig({ DISABLED_PROVIDERS: 'rdap,whois' })).toThrow(/Known providers/)
  })
})
