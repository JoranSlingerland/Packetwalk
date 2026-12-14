export type IpVersion = 4 | 6

export interface IpAddress {
  version: IpVersion
  value: bigint
}

export class IpParseError extends Error {
  constructor(
    input: string,
    readonly reason: string,
  ) {
    super(`Invalid IP address "${input}": ${reason}`)
    this.name = 'IpParseError'
  }
}

export const bitsOf = (version: IpVersion): number => (version === 4 ? 32 : 128)

export const maxValue = (version: IpVersion): bigint => (1n << BigInt(bitsOf(version))) - 1n

function parseIpv4Value(text: string, original: string): bigint {
  const parts = text.split('.')
  if (parts.length !== 4) throw new IpParseError(original, 'IPv4 needs four octets')
  let value = 0n
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) throw new IpParseError(original, `bad octet "${part}"`)
    if (part.length > 1 && part.startsWith('0')) {
      throw new IpParseError(original, `leading zero in octet "${part}" is ambiguous`)
    }
    const n = Number(part)
    if (n > 255) throw new IpParseError(original, `octet ${n} is above 255`)
    value = (value << 8n) | BigInt(n)
  }
  return value
}

function parseIpv6Value(text: string, original: string): bigint {
  if (text.includes('%')) throw new IpParseError(original, 'zone IDs are not supported')

  // An embedded IPv4 tail (::ffff:1.2.3.4) becomes two hex groups.
  let body = text
  let tail: number[] = []
  const lastColon = body.lastIndexOf(':')
  if (body.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4Value(body.slice(lastColon + 1), original)
    tail = [Number(v4 >> 16n), Number(v4 & 0xffffn)]
    body = body.slice(0, lastColon + 1)
    // "::ffff:" -> "::ffff"; a bare "::" stays as it is.
    if (!body.endsWith('::')) body = body.slice(0, -1)
  }

  const halves = body.split('::')
  if (halves.length > 2) throw new IpParseError(original, '"::" may appear only once')

  const toGroups = (s: string): string[] => (s === '' ? [] : s.split(':'))
  const head = toGroups(halves[0] ?? '')
  const rest = halves.length === 2 ? toGroups(halves[1] ?? '') : []

  const groups: number[] = []
  for (const g of [...head, ...rest]) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) throw new IpParseError(original, `bad group "${g}"`)
  }

  const explicit = head.length + rest.length + tail.length
  if (halves.length === 2) {
    if (explicit > 7) throw new IpParseError(original, '"::" must stand for at least one group')
    groups.push(...head.map((g) => parseInt(g, 16)))
    groups.push(...Array.from({ length: 8 - explicit }, () => 0))
    groups.push(...rest.map((g) => parseInt(g, 16)))
  } else {
    if (explicit !== 8) throw new IpParseError(original, 'IPv6 needs eight groups')
    groups.push(...head.map((g) => parseInt(g, 16)))
  }
  groups.push(...tail)

  return groups.reduce((acc, g) => (acc << 16n) | BigInt(g), 0n)
}

export function parseIp(input: string): IpAddress {
  const text = input.trim()
  if (text === '') throw new IpParseError(input, 'empty')
  if (text.includes(':')) return { version: 6, value: parseIpv6Value(text, input) }
  return { version: 4, value: parseIpv4Value(text, input) }
}

export function tryParseIp(input: string): IpAddress | undefined {
  try {
    return parseIp(input)
  } catch {
    return undefined
  }
}

function formatIpv4Value(value: bigint): string {
  return [24n, 16n, 8n, 0n].map((shift) => ((value >> shift) & 0xffn).toString()).join('.')
}

export function isIpv4Mapped(addr: IpAddress): boolean {
  return addr.version === 6 && addr.value >> 32n === 0xffffn
}

export interface FormatOptions {
  /** IPv6 only: false gives all eight groups, zero padded. Default true (RFC 5952). */
  compress?: boolean
}

export function formatIp(addr: IpAddress, options: FormatOptions = {}): string {
  if (addr.version === 4) return formatIpv4Value(addr.value)

  const compress = options.compress ?? true
  const groups = Array.from({ length: 8 }, (_, i) => Number((addr.value >> BigInt(112 - i * 16)) & 0xffffn))

  if (!compress) return groups.map((g) => g.toString(16).padStart(4, '0')).join(':')

  if (isIpv4Mapped(addr)) return `::ffff:${formatIpv4Value(addr.value & 0xffffffffn)}`

  // RFC 5952: compress the longest run of two or more zero groups, the first on a tie.
  let bestStart = -1
  let bestLen = 0
  for (let i = 0; i < 8;) {
    if (groups[i] !== 0) {
      i++
      continue
    }
    let j = i
    while (j < 8 && groups[j] === 0) j++
    if (j - i > bestLen) {
      bestStart = i
      bestLen = j - i
    }
    i = j
  }

  const hex = groups.map((g) => g.toString(16))
  if (bestLen < 2) return hex.join(':')
  const left = hex.slice(0, bestStart).join(':')
  const right = hex.slice(bestStart + bestLen).join(':')
  return `${left}::${right}`
}

export function compareIp(a: IpAddress, b: IpAddress): number {
  if (a.version !== b.version) return a.version - b.version
  return a.value < b.value ? -1 : a.value > b.value ? 1 : 0
}
