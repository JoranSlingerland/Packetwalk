import { describe, expect, it } from 'vitest'
import { formatCidr, formatIp } from '@/core/ip'
import { readAddressInput } from '@/tools/subnet/read-input'

describe('readAddressInput', () => {
  it('reads a prefix, keeping the typed address', () => {
    const r = readAddressInput('10.1.2.3/24')
    expect(r.kind).toBe('prefix')
    if (r.kind !== 'prefix') return
    expect(formatCidr(r.parsed.cidr)).toBe('10.1.2.0/24')
    expect(formatIp(r.parsed.address)).toBe('10.1.2.3')
    expect(readAddressInput('2001:db8::/48').kind).toBe('prefix')
  })

  it('reads a range', () => {
    expect(readAddressInput('10.0.0.10-10.0.0.100').kind).toBe('range')
    expect(readAddressInput(' 10.0.0.10 - 10.0.0.100 ').kind).toBe('range')
    expect(() => readAddressInput('10.0.0.100-10.0.0.10')).toThrow(/after the last/)
  })

  it('reads prefix lengths, picking IPv6 above /32', () => {
    expect(readAddressInput('/20')).toMatchObject({ kind: 'mask', mask: { version: 4, prefix: 20, inputKind: 'prefix' } })
    expect(readAddressInput('24')).toMatchObject({ kind: 'mask', mask: { version: 4, prefix: 24 } })
    expect(readAddressInput('/64')).toMatchObject({ kind: 'mask', mask: { version: 6, prefix: 64 } })
    expect(() => readAddressInput('/200')).toThrow(/longer than any address/)
  })

  it('reads dotted masks and wildcards, and keeps them as addresses too', () => {
    const mask = readAddressInput('255.255.240.0')
    expect(mask).toMatchObject({ kind: 'mask', mask: { prefix: 20, inputKind: 'mask' } })
    expect(mask.kind === 'mask' && mask.address && formatIp(mask.address)).toBe('255.255.240.0')
    expect(readAddressInput('0.0.15.255')).toMatchObject({ kind: 'mask', mask: { prefix: 20, inputKind: 'wildcard' } })
  })

  it('reads anything else that parses as an address as an address', () => {
    expect(readAddressInput('10.0.0.5').kind).toBe('address')
    expect(readAddressInput('2001:db8:0:0:0:ff00:42:8329').kind).toBe('address')
    // IPv6 is never read as a mask, even when its bits are contiguous.
    expect(readAddressInput('ffff:ffff::').kind).toBe('address')
  })

  it('says why it reads nothing', () => {
    expect(() => readAddressInput('')).toThrow(/Enter a prefix/)
    expect(() => readAddressInput('hello')).toThrow(/not a prefix, address, mask or range/)
    expect(() => readAddressInput('10.0.0.0/33')).toThrow(/above 32/)
  })
})
