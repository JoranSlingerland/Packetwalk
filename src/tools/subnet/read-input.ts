import { parseCidrDetailed, parseMaskInput, parseRange, tryParseIp, type IpAddress, type IpRange, type MaskForms, type ParsedCidr } from '@/core/ip'

/** What the Subnet calculator's one input holds. */
export type AddressInput =
  | { kind: 'prefix'; parsed: ParsedCidr }
  | { kind: 'range'; range: IpRange }
  /** A prefix length, mask or wildcard; a dotted one is also an address, which `address` holds. */
  | { kind: 'mask'; mask: MaskForms; address?: IpAddress }
  | { kind: 'address'; address: IpAddress }

/**
 * Reads a prefix ("10.0.0.0/24"), a range ("10.0.0.10-10.0.0.100"), a prefix length ("/20" or
 * "20"), a mask or wildcard ("255.255.240.0", "0.0.15.255") or a plain address. Throws with
 * the reason when it is none of them.
 */
export function readAddressInput(input: string): AddressInput {
  const text = input.trim()
  if (!text) throw new Error('Enter a prefix, address, mask or range')
  if (text.includes('-')) return { kind: 'range', range: parseRange(text) }
  const length = /^\/?(\d{1,3})$/.exec(text)
  if (length) {
    const prefix = Number(length[1])
    if (prefix > 128) throw new Error(`/${prefix} is longer than any address (IPv6 has 128 bits)`)
    return { kind: 'mask', mask: parseMaskInput(text, prefix > 32 ? 6 : 4) }
  }
  if (text.includes('/')) return { kind: 'prefix', parsed: parseCidrDetailed(text) }
  const address = tryParseIp(text)
  if (!address) throw new Error(`"${text}" is not a prefix, address, mask or range`)
  // Dotted IPv4 with contiguous bits is read as a mask or wildcard too; IPv6 masks are rare enough to leave out.
  if (address.version === 4) {
    try {
      return { kind: 'mask', mask: parseMaskInput(text), address }
    } catch {
      // not a mask: just an address
    }
  }
  return { kind: 'address', address }
}
