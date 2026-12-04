import { describe, expect, it } from 'vitest'
import {
  classifyIp,
  formatCidr,
  formatIp,
  formatListCidr,
  parseCidr,
  parseIp,
  parseIpList,
  parseMaskInput,
  toBinary,
  toHex,
  toReverseDns,
  uniqueSortedCidrs,
} from '@/core/ip'

describe('parseMaskInput', () => {
  it.each([
    ['/24', 24, 'prefix'],
    ['24', 24, 'prefix'],
    ['255.255.255.0', 24, 'mask'],
    ['255.255.240.0', 20, 'mask'],
    ['0.0.0.255', 24, 'wildcard'],
    ['0.0.15.255', 20, 'wildcard'],
    ['255.255.255.255', 32, 'mask'],
    ['0.0.0.0', 0, 'mask'],
    ['ffff:ffff:ffff:ffff::', 64, 'mask'],
  ] as const)('%s', (input, prefix, kind) => {
    const m = parseMaskInput(input)
    expect([m.prefix, m.inputKind]).toEqual([prefix, kind])
  })

  it('reads a bare number as IPv6 when asked', () => {
    expect(parseMaskInput('64', 6)).toMatchObject({ version: 6, prefix: 64 })
  })

  it.each(['255.0.255.0', '33', 'abc', '0.255.0.255'])('rejects %j', (input) => {
    expect(() => parseMaskInput(input)).toThrow(/^Invalid mask/)
  })
})

describe('representations', () => {
  it('binary, hex and reverse DNS', () => {
    const v4 = parseIp('10.100.1.4')
    expect(toBinary(v4)).toBe('00001010.01100100.00000001.00000100')
    expect(toHex(v4)).toBe('0x0a640104')
    expect(toReverseDns(v4)).toBe('4.1.100.10.in-addr.arpa')
    const v6 = parseIp('2001:db8::1')
    expect(toBinary(v6).split(':')[0]).toBe('0010000000000001')
    expect(toReverseDns(v6)).toBe('1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa')
  })
})

describe('classifyIp', () => {
  it.each([
    ['10.1.2.3', 'private', 'Private network'],
    ['100.64.1.1', 'shared', 'Shared address space (CGNAT)'],
    ['203.0.113.7', 'documentation', 'Documentation (TEST-NET-3)'],
    ['8.8.8.8', 'public', undefined],
    ['168.63.129.16', 'azure', 'Azure platform (WireServer)'],
    ['169.254.169.254', 'azure', 'Azure Instance Metadata Service (IMDS)'],
    ['169.254.1.1', 'link-local', 'Link-local'],
    ['fd00::1', 'private', 'Unique local address (ULA)'],
    ['2001:db8::1', 'documentation', 'Documentation'],
    ['2606:4700::1111', 'public', undefined],
  ])('%s', (ip, category, name) => {
    const c = classifyIp(parseIp(ip))
    expect(c.category).toBe(category)
    expect(c.matches[0]?.name).toBe(name)
  })

  it('lists every match, most specific first, and Azure VNet restrictions', () => {
    const c = classifyIp(parseIp('169.254.169.254'))
    expect(c.matches.map((m) => m.cidrText)).toEqual(['169.254.169.254/32', '169.254.0.0/16'])
    expect(c.azureDisallowed).toEqual([{ cidr: '169.254.0.0/16', label: 'link local' }])
  })

  it('unwraps IPv4-mapped addresses', () => {
    const c = classifyIp(parseIp('::ffff:10.0.0.1'))
    expect(c.embeddedIpv4 && formatIp(c.embeddedIpv4)).toBe('10.0.0.1')
  })
})

describe('parseIpList', () => {
  it('pulls addresses out of messy text', () => {
    const text = `Allow from 10.0.0.1, 10.0.0.2;10.0.0.0/24
      "192.168.1.10 - 192.168.1.12" [2001:db8::1] fe80::1/64 and 999.1.1.1.`
    const r = parseIpList(text)
    expect(r.entries.map((e) => [e.text, e.kind])).toEqual([
      ['10.0.0.1', 'ip'],
      ['10.0.0.2', 'ip'],
      ['10.0.0.0/24', 'cidr'],
      ['192.168.1.10-192.168.1.12', 'range'],
      ['2001:db8::1', 'ip'],
      ['fe80::1/64', 'cidr'],
    ])
    expect(r.entries[5]!.hostBitsSet).toBe(true)
    expect(r.invalid.map((i) => i.text)).toEqual(['999.1.1.1.'])
    expect(r.ignored).toEqual(['Allow', 'from', 'and'])
  })

  it('sorts and dedupes, with bare host output', () => {
    const r = parseIpList('10.0.0.2 10.0.0.1 10.0.0.2 10.0.0.0/31 ::1')
    const unique = uniqueSortedCidrs(r.entries)
    expect(unique.map((c) => formatListCidr(c, true))).toEqual(['10.0.0.0/31', '10.0.0.1', '10.0.0.2', '::1'])
    expect(formatCidr(parseCidr('10.0.0.1'))).toBe('10.0.0.1/32')
  })
})
