import { bitsOf, formatIp, IpParseError, maxValue, parseIp, type IpAddress, type IpVersion } from './address'

/** A network prefix. `network` always has its host bits cleared. */
export interface Cidr {
  version: IpVersion
  network: bigint
  prefix: number
}

export class CidrParseError extends Error {
  constructor(input: string, reason: string) {
    super(`Invalid prefix "${input}": ${reason}`)
    this.name = 'CidrParseError'
  }
}

export interface ParsedCidr {
  cidr: Cidr
  /** The address as written, before host bits were cleared. */
  address: IpAddress
  /** True when the input had host bits set, e.g. 10.0.0.5/24. */
  hostBitsSet: boolean
}

export function maskOf(version: IpVersion, prefix: number): bigint {
  const bits = bitsOf(version)
  return prefix === 0 ? 0n : (maxValue(version) >> BigInt(bits - prefix)) << BigInt(bits - prefix)
}

export function hostMaskOf(version: IpVersion, prefix: number): bigint {
  return maxValue(version) ^ maskOf(version, prefix)
}

/**
 * Parse "10.0.0.0/8" or "2001:db8::/32". A bare address is taken as a host
 * prefix (/32 or /128).
 */
export function parseCidrDetailed(input: string): ParsedCidr {
  const text = input.trim()
  const slash = text.indexOf('/')
  const addrText = slash === -1 ? text : text.slice(0, slash)

  let address: IpAddress
  try {
    address = parseIp(addrText)
  } catch (e) {
    // Pass on the address error's reason, not its message, so the input isn't quoted twice.
    throw new CidrParseError(input, e instanceof IpParseError ? e.reason : (e as Error).message)
  }

  const bits = bitsOf(address.version)
  let prefix = bits
  if (slash !== -1) {
    const prefixText = text.slice(slash + 1)
    if (!/^\d{1,3}$/.test(prefixText)) throw new CidrParseError(input, `bad prefix length "${prefixText}"`)
    prefix = Number(prefixText)
    if (prefix > bits) throw new CidrParseError(input, `prefix length ${prefix} is above ${bits}`)
  }

  const network = address.value & maskOf(address.version, prefix)
  return {
    cidr: { version: address.version, network, prefix },
    address,
    hostBitsSet: network !== address.value,
  }
}

export function parseCidr(input: string): Cidr {
  return parseCidrDetailed(input).cidr
}

export function tryParseCidr(input: string): Cidr | undefined {
  try {
    return parseCidr(input)
  } catch {
    return undefined
  }
}

export function formatCidr(cidr: Cidr): string {
  return `${formatIp({ version: cidr.version, value: cidr.network })}/${cidr.prefix}`
}

export function firstAddress(cidr: Cidr): IpAddress {
  return { version: cidr.version, value: cidr.network }
}

export function lastAddress(cidr: Cidr): IpAddress {
  return { version: cidr.version, value: cidr.network | hostMaskOf(cidr.version, cidr.prefix) }
}

/** Total addresses in the prefix, including network and broadcast. */
export function sizeOf(cidr: Cidr): bigint {
  return 1n << BigInt(bitsOf(cidr.version) - cidr.prefix)
}

export function containsIp(cidr: Cidr, addr: IpAddress): boolean {
  return cidr.version === addr.version && (addr.value & maskOf(cidr.version, cidr.prefix)) === cidr.network
}

/** True when `inner` lies entirely within `outer` (equal counts). */
export function containsCidr(outer: Cidr, inner: Cidr): boolean {
  return outer.version === inner.version && outer.prefix <= inner.prefix && (inner.network & maskOf(outer.version, outer.prefix)) === outer.network
}

export function overlaps(a: Cidr, b: Cidr): boolean {
  return containsCidr(a, b) || containsCidr(b, a)
}

export function compareCidr(a: Cidr, b: Cidr): number {
  if (a.version !== b.version) return a.version - b.version
  if (a.network !== b.network) return a.network < b.network ? -1 : 1
  return a.prefix - b.prefix
}

export function cidrEquals(a: Cidr, b: Cidr): boolean {
  return compareCidr(a, b) === 0
}
