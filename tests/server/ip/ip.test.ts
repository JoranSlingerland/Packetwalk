import { describe, expect, it } from 'vitest'
import { InputError } from '../../../server/dns/trace'
import { RateLimiter } from '../../../server/rate-limit'
import { parseIpRequest } from '../../../server/ip/lookup'
import { parseRdap } from '../../../server/ip/rdap'

describe('parseIpRequest', () => {
  it('accepts public addresses and keeps only known providers, in display order', () => {
    expect(parseIpRequest(' 8.8.8.8 ', ['rdap', 'geo', 'bogus'])).toEqual({ ip: '8.8.8.8', providers: ['geo', 'rdap'] })
    expect(parseIpRequest('2001:4860:4860:0:0:0:0:8888', []).ip).toBe('2001:4860:4860::8888')
  })

  it('refuses private, special and malformed input', () => {
    for (const ip of ['10.0.0.1', '192.168.1.1', '100.64.0.1', '127.0.0.1', '169.254.169.254', '168.63.129.16', '2001:db8::1', 'fe80::1', 'nope', 42]) {
      expect(() => parseIpRequest(ip, ['geo'])).toThrow(InputError)
    }
    expect(() => parseIpRequest('8.8.8.8', 'geo')).toThrow(/list of providers/)
  })
})

describe('parseRdap', () => {
  it('reads the network, registrant and nested abuse contact', () => {
    const r = parseRdap(
      {
        handle: 'NET-8-8-8-0-2',
        name: 'GOGL',
        type: 'DIRECT ALLOCATION',
        startAddress: '8.8.8.0',
        endAddress: '8.8.8.255',
        cidr0_cidrs: [{ v4prefix: '8.8.8.0', length: 24 }],
        events: [
          { eventAction: 'registration', eventDate: '2023-12-28T17:24:33-05:00' },
          { eventAction: 'last changed', eventDate: '2024-01-02T00:00:00Z' },
        ],
        entities: [
          {
            roles: ['registrant'],
            vcardArray: ['vcard', [['fn', {}, 'text', 'Google LLC']]],
            entities: [{ roles: ['abuse'], vcardArray: ['vcard', [['email', {}, 'text', 'network-abuse@google.com']]] }],
          },
        ],
      },
      'rdap.arin.net',
    )
    expect(r).toEqual({
      source: 'rdap.arin.net',
      handle: 'NET-8-8-8-0-2',
      name: 'GOGL',
      type: 'DIRECT ALLOCATION',
      range: '8.8.8.0 – 8.8.8.255',
      cidrs: ['8.8.8.0/24'],
      country: undefined,
      registrant: 'Google LLC',
      abuseEmails: ['network-abuse@google.com'],
      registered: '2023-12-28T17:24:33-05:00',
      lastChanged: '2024-01-02T00:00:00Z',
    })
  })
})

describe('RateLimiter', () => {
  it('allows the limit per window, then says how long to wait', () => {
    const rl = new RateLimiter(2, 60_000)
    expect(rl.take('a', 0)).toBe(0)
    expect(rl.take('a', 1)).toBe(0)
    expect(rl.take('a', 2)).toBe(60)
    expect(rl.take('b', 2)).toBe(0)
    expect(rl.take('a', 60_000)).toBe(0)
  })
})
