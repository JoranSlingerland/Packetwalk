import { describe, expect, it } from 'vitest'
import {
  containsCidr,
  containsIp,
  formatCidr,
  formatIp,
  lastAddress,
  maskOf,
  overlaps,
  parseCidr,
  parseCidrDetailed,
  parseIp,
  sizeOf,
  tryParseIp,
} from '@/core/ip'

describe('parseIp / formatIp', () => {
  it.each([
    ['0.0.0.0', '0.0.0.0'],
    ['255.255.255.255', '255.255.255.255'],
    ['10.100.1.4', '10.100.1.4'],
    [' 192.168.0.1 ', '192.168.0.1'],
  ])('IPv4 %s', (input, out) => {
    expect(formatIp(parseIp(input))).toBe(out)
  })

  it.each([
    ['::', '::'],
    ['::1', '::1'],
    ['2001:DB8:0:0:0:0:0:1', '2001:db8::1'],
    ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'], // first run on a tie
    ['2001:db8:0:1:1:1:1:1', '2001:db8:0:1:1:1:1:1'], // a single zero is not compressed
    ['fe80::', 'fe80::'],
    ['::ffff:10.0.0.1', '::ffff:10.0.0.1'],
    ['::ffff:a00:1', '::ffff:10.0.0.1'],
    ['1:2:3:4:5:6:1.2.3.4', '1:2:3:4:5:6:102:304'],
    ['::1.2.3.4', '::102:304'],
  ])('IPv6 %s -> %s', (input, out) => {
    expect(formatIp(parseIp(input))).toBe(out)
  })

  it('expands IPv6 on request', () => {
    expect(formatIp(parseIp('2001:db8::1'), { compress: false })).toBe('2001:0db8:0000:0000:0000:0000:0000:0001')
  })

  it.each(['', '1.2.3', '1.2.3.4.5', '256.0.0.0', '01.2.3.4', '1.2.3.a', '1::2::3', '12345::', '1:2:3:4:5:6:7:8:9', 'fe80::1%eth0', ':1', '1:2:3:4:5:6:7::8'])(
    'rejects %j',
    (input) => {
      expect(tryParseIp(input)).toBeUndefined()
    },
  )
})

describe('parseCidr', () => {
  it('normalizes host bits and reports them', () => {
    const p = parseCidrDetailed('10.0.0.5/24')
    expect(formatCidr(p.cidr)).toBe('10.0.0.0/24')
    expect(p.hostBitsSet).toBe(true)
  })

  it('reads a bare address as a host route', () => {
    expect(formatCidr(parseCidr('10.1.2.3'))).toBe('10.1.2.3/32')
    expect(formatCidr(parseCidr('2001:db8::1'))).toBe('2001:db8::1/128')
  })

  it.each(['10.0.0.0/33', '::/129', '10.0.0.0/', '10.0.0.0/-1', '10.0.0.0/8/8'])('rejects %j', (input) => {
    expect(() => parseCidr(input)).toThrow(/^Invalid prefix/)
  })

  it.each([
    ['0.0.0.0/0', 2n ** 32n, '255.255.255.255'],
    ['10.0.0.0/31', 2n, '10.0.0.1'],
    ['10.0.0.7/32', 1n, '10.0.0.7'],
    ['::/0', 2n ** 128n, 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'],
    ['2001:db8::/127', 2n, '2001:db8::1'],
    ['2001:db8::1/128', 1n, '2001:db8::1'],
  ])('edges: %s', (input, size, last) => {
    const c = parseCidr(input)
    expect(sizeOf(c)).toBe(size)
    expect(formatIp(lastAddress(c))).toBe(last)
  })

  it('builds masks', () => {
    expect(formatIp({ version: 4, value: maskOf(4, 0) })).toBe('0.0.0.0')
    expect(formatIp({ version: 4, value: maskOf(4, 20) })).toBe('255.255.240.0')
    expect(formatIp({ version: 4, value: maskOf(4, 32) })).toBe('255.255.255.255')
  })
})

describe('containment and overlap', () => {
  it('contains', () => {
    expect(containsIp(parseCidr('10.100.0.0/16'), parseIp('10.100.255.1'))).toBe(true)
    expect(containsIp(parseCidr('10.100.0.0/16'), parseIp('10.101.0.1'))).toBe(false)
    expect(containsIp(parseCidr('0.0.0.0/0'), parseIp('::1'))).toBe(false) // versions never mix
    expect(containsCidr(parseCidr('10.0.0.0/8'), parseCidr('10.100.1.0/26'))).toBe(true)
    expect(containsCidr(parseCidr('10.100.1.0/26'), parseCidr('10.0.0.0/8'))).toBe(false)
  })

  it('overlaps', () => {
    expect(overlaps(parseCidr('10.0.0.0/8'), parseCidr('10.1.0.0/16'))).toBe(true)
    expect(overlaps(parseCidr('10.0.0.0/24'), parseCidr('10.0.1.0/24'))).toBe(false)
    expect(overlaps(parseCidr('2001:db8::/32'), parseCidr('2001:db8:ffff::/48'))).toBe(true)
  })
})
