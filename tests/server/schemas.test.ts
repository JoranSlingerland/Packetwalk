import { describe, expect, it } from 'vitest'
import { ipRequest, portsRequest, tlsRequest, traceRequest } from '../../server/schemas'

const error = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message

describe('traceRequest', () => {
  it('normalizes names, and turns an address into its PTR name', () => {
    expect(traceRequest.parse({ name: 'WWW.Example.COM.', type: 'aaaa' })).toEqual({ name: 'www.example.com', type: 'AAAA' })
    expect(traceRequest.parse({ name: '8.8.4.4', type: 'A' })).toEqual({ name: '4.4.8.8.in-addr.arpa', type: 'PTR' })
    expect(traceRequest.parse({ name: '_sip._tcp.example.com', type: 'SRV' }).name).toBe('_sip._tcp.example.com')
  })

  it('refuses bad names and types with a readable message', () => {
    expect(error(traceRequest.safeParse({ name: 'bad name.com', type: 'A' }))).toBe('"bad name" is not a valid DNS label')
    expect(error(traceRequest.safeParse({ name: '-x.com', type: 'A' }))).toBe('"-x" is not a valid DNS label')
    expect(error(traceRequest.safeParse({ name: 'example.com', type: 'ANY' }))).toBe('Unsupported record type ANY')
    expect(error(traceRequest.safeParse({ name: `${'a'.repeat(64)}.com`, type: 'A' }))).toMatch(/not a valid DNS label/)
    expect(error(traceRequest.safeParse({ name: '.', type: 'A' }))).toBe('A name is 1 to 253 characters long')
    expect(error(traceRequest.safeParse({ name: 42, type: 'A' }))).toBe('Expected a name and a record type')
  })
})

describe('ipRequest', () => {
  it('accepts public addresses and keeps only known providers, in display order', () => {
    expect(ipRequest.parse({ ip: ' 8.8.8.8 ', providers: ['rdap', 'geo', 'bogus'] })).toEqual({ ip: '8.8.8.8', providers: ['geo', 'rdap'] })
    expect(ipRequest.parse({ ip: '2001:4860:4860:0:0:0:0:8888', providers: [] }).ip).toBe('2001:4860:4860::8888')
  })

  it('refuses private, special and malformed input', () => {
    for (const ip of ['10.0.0.1', '192.168.1.1', '100.64.0.1', '127.0.0.1', '169.254.169.254', '168.63.129.16', '2001:db8::1', 'fe80::1']) {
      expect(error(ipRequest.safeParse({ ip, providers: ['geo'] }))).toBe('Only public addresses can be looked up online')
    }
    expect(error(ipRequest.safeParse({ ip: 'nope', providers: [] }))).toBe('Expected an IPv4 or IPv6 address')
    expect(error(ipRequest.safeParse({ ip: 42, providers: [] }))).toBe('Expected an IPv4 or IPv6 address')
    expect(error(ipRequest.safeParse({ ip: '8.8.8.8', providers: 'geo' }))).toBe('Expected a list of providers')
  })

  it('accepts a host name or public address and a port for certificate checks', () => {
    expect(tlsRequest.parse({ host: 'WWW.Example.com.', port: 443 })).toEqual({ host: 'www.example.com', port: 443 })
    expect(tlsRequest.parse({ host: '[2606:4700::1111]', port: 8443 })).toEqual({ host: '2606:4700::1111', port: 8443 })
    const err = (body: unknown) => tlsRequest.safeParse(body).error?.issues[0]?.message
    expect(err({ host: '192.168.1.1', port: 443 })).toMatch(/public/)
    expect(err({ host: 'localhost', port: 443 })).toMatch(/host name/)
    expect(err({ host: 'bad_label-.com', port: 443 })).toMatch(/host name/)
    expect(err({ host: 'example.com', port: 0 })).toMatch(/1 to 65535/)
    expect(err({ host: 'example.com', port: 1.5 })).toMatch(/port/)
  })

  it('takes up to 10 distinct ports for a port check', () => {
    expect(portsRequest.parse({ host: 'example.com', ports: [443, 22, 443, 80] })).toEqual({ host: 'example.com', ports: [22, 80, 443] })
    const err = (body: unknown) => portsRequest.safeParse(body).error?.issues[0]?.message
    expect(err({ host: 'example.com', ports: [] })).toMatch(/at least one/)
    expect(err({ host: 'example.com', ports: Array.from({ length: 11 }, (_, i) => i + 1) })).toMatch(/At most 10/)
    expect(err({ host: 'example.com', ports: [70000] })).toMatch(/1 to 65535/)
    expect(err({ host: '127.0.0.1', ports: [22] })).toMatch(/public/)
  })
})
