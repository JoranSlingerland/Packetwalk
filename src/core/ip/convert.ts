import { bitsOf, maxValue, parseIp, type IpAddress, type IpVersion } from './address'
import { maskOf } from './cidr'

export class MaskParseError extends Error {
  constructor(input: string, reason: string) {
    super(`Invalid mask "${input}": ${reason}`)
    this.name = 'MaskParseError'
  }
}

export interface MaskForms {
  version: IpVersion
  prefix: number
  /** How the input was written. */
  inputKind: 'prefix' | 'mask' | 'wildcard'
}

/** Number of leading one bits, or undefined when the ones aren't contiguous. */
function contiguousPrefix(value: bigint, bits: number): number | undefined {
  let prefix = 0
  while (prefix < bits && (value >> BigInt(bits - 1 - prefix)) & 1n) prefix++
  return maskOf(bits === 32 ? 4 : 6, prefix) === value ? prefix : undefined
}

/**
 * Read "/24", "24", "255.255.255.0" or the wildcard "0.0.0.255". A bare number
 * is IPv4 unless `version` says otherwise. An address form that works as both
 * a mask and a wildcard (all zeros or all ones) is read as a mask.
 */
export function parseMaskInput(input: string, version: IpVersion = 4): MaskForms {
  const text = input.trim().replace(/^\//, '')
  if (/^\d{1,3}$/.test(text)) {
    const prefix = Number(text)
    if (prefix > bitsOf(version)) throw new MaskParseError(input, `prefix above /${bitsOf(version)}`)
    return { version, prefix, inputKind: 'prefix' }
  }

  let addr: IpAddress
  try {
    addr = parseIp(text)
  } catch {
    throw new MaskParseError(input, 'not a prefix length, mask or wildcard')
  }
  const bits = bitsOf(addr.version)
  const asMask = contiguousPrefix(addr.value, bits)
  if (asMask !== undefined) return { version: addr.version, prefix: asMask, inputKind: 'mask' }
  const asWildcard = contiguousPrefix(maxValue(addr.version) ^ addr.value, bits)
  if (asWildcard !== undefined) return { version: addr.version, prefix: asWildcard, inputKind: 'wildcard' }
  throw new MaskParseError(input, 'the one bits are not contiguous, so it is neither a mask nor a wildcard')
}

/** Binary form: IPv4 as four dotted octets, IPv6 as eight colon-separated 16-bit groups. */
export function toBinary(addr: IpAddress): string {
  const groupBits = addr.version === 4 ? 8 : 16
  const groups = bitsOf(addr.version) / groupBits
  const out: string[] = []
  for (let i = groups - 1; i >= 0; i--) {
    const g = (addr.value >> BigInt(i * groupBits)) & ((1n << BigInt(groupBits)) - 1n)
    out.push(g.toString(2).padStart(groupBits, '0'))
  }
  return out.join(addr.version === 4 ? '.' : ':')
}

export function toHex(addr: IpAddress): string {
  return '0x' + addr.value.toString(16).padStart(bitsOf(addr.version) / 4, '0')
}

/** The reverse-DNS name (in-addr.arpa or ip6.arpa) for an address. */
export function toReverseDns(addr: IpAddress): string {
  if (addr.version === 4) {
    const octets = [0n, 8n, 16n, 24n].map((s) => ((addr.value >> s) & 0xffn).toString())
    return `${octets.join('.')}.in-addr.arpa`
  }
  const nibbles = addr.value.toString(16).padStart(32, '0').split('').reverse()
  return `${nibbles.join('.')}.ip6.arpa`
}
