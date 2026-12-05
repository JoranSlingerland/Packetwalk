// A small DER reader: enough of ASN.1 to read certificates, requests and keys.

export interface Node {
  /** Tag class: 0 universal, 1 application, 2 context-specific, 3 private. */
  cls: number
  constructed: boolean
  /** Tag number within its class. */
  tag: number
  /** The whole element, header included. */
  raw: Uint8Array
  /** The contents only. */
  value: Uint8Array
  children: Node[]
}

export class DerError extends Error {}

export const TAG = {
  BOOLEAN: 1,
  INTEGER: 2,
  BIT_STRING: 3,
  OCTET_STRING: 4,
  NULL: 5,
  OID: 6,
  UTF8: 12,
  SEQUENCE: 16,
  SET: 17,
  PRINTABLE: 19,
  T61: 20,
  IA5: 22,
  UTC_TIME: 23,
  GENERALIZED_TIME: 24,
  VISIBLE: 26,
  UNIVERSAL: 28,
  BMP: 30,
} as const

function readOne(bytes: Uint8Array, start: number, depth: number): { node: Node; end: number } {
  if (depth > 40) throw new DerError('Nested too deeply')
  if (start + 2 > bytes.length) throw new DerError('Truncated data')
  const first = bytes[start]!
  const cls = first >> 6
  const constructed = (first & 0x20) !== 0
  let tag = first & 0x1f
  let pos = start + 1
  if (tag === 0x1f) {
    tag = 0
    for (let i = 0; ; i++) {
      if (pos >= bytes.length || i > 3) throw new DerError('Bad tag')
      const b = bytes[pos++]!
      tag = tag * 128 + (b & 0x7f)
      if (!(b & 0x80)) break
    }
  }
  if (pos >= bytes.length) throw new DerError('Truncated data')
  let length = bytes[pos++]!
  if (length & 0x80) {
    const count = length & 0x7f
    if (count === 0 || count > 4) throw new DerError('Indefinite or oversized length (not DER)')
    length = 0
    for (let i = 0; i < count; i++) {
      if (pos >= bytes.length) throw new DerError('Truncated data')
      length = length * 256 + bytes[pos++]!
    }
  }
  const end = pos + length
  if (end > bytes.length) throw new DerError('Truncated data')
  const value = bytes.subarray(pos, end)
  const children: Node[] = []
  if (constructed) {
    let p = 0
    while (p < value.length) {
      const r = readOne(value, p, depth + 1)
      children.push(r.node)
      p = r.end
    }
  }
  return { node: { cls, constructed, tag, raw: bytes.subarray(start, end), value, children }, end }
}

/** Reads one DER element; trailing bytes are an error. */
export function parseDer(bytes: Uint8Array): Node {
  const { node, end } = readOne(bytes, 0, 0)
  if (end !== bytes.length) throw new DerError('Extra data after the end')
  return node
}

/** Reads the contents of a primitive element as DER (e.g. inside an OCTET STRING or BIT STRING). */
export function parseInner(n: Node): Node {
  return parseDer(n.tag === TAG.BIT_STRING && n.cls === 0 ? n.value.subarray(1) : n.value)
}

// The narrowed types keep a failed check from ruling out every other Node in an else branch.
export const isUniversal = (n: Node | undefined, tag: number): n is Node & { cls: 0 } => !!n && n.cls === 0 && n.tag === tag
export const isContext = (n: Node | undefined, tag: number): n is Node & { cls: 2 } => !!n && n.cls === 2 && n.tag === tag

export function expect(n: Node | undefined, tag: number, what: string): Node {
  if (!isUniversal(n, tag)) throw new DerError(`Expected ${what}`)
  return n
}

export function oid(n: Node): string {
  const v = expect(n, TAG.OID, 'an object identifier').value
  if (v.length === 0) throw new DerError('Empty object identifier')
  const parts: number[] = []
  let acc = 0
  for (const b of v) {
    acc = acc * 128 + (b & 0x7f)
    if (!(b & 0x80)) {
      parts.push(acc)
      acc = 0
    }
  }
  const first = parts.shift()!
  const a = first < 40 ? 0 : first < 80 ? 1 : 2
  return [a, first - a * 40, ...parts].join('.')
}

export const hex = (bytes: Uint8Array, sep = '') => [...bytes].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(sep)

/** An INTEGER as colon-separated hex, without the sign byte. */
export function integerHex(n: Node): string {
  let v = expect(n, TAG.INTEGER, 'an integer').value
  while (v.length > 1 && v[0] === 0) v = v.subarray(1)
  return hex(v, ':')
}

/** Bits in an INTEGER's magnitude, e.g. an RSA modulus. */
export function integerBits(n: Node): number {
  let v = n.value
  while (v.length > 1 && v[0] === 0) v = v.subarray(1)
  return v.length === 0 ? 0 : (v.length - 1) * 8 + (32 - Math.clz32(v[0]!))
}

export function smallInteger(n: Node): number {
  const v = expect(n, TAG.INTEGER, 'an integer').value
  if (v.length > 6) throw new DerError('Integer too large')
  let x = v[0]! & 0x80 ? -1 : 0
  for (const b of v) x = x * 256 + b
  return x
}

export function bool(n: Node): boolean {
  return expect(n, TAG.BOOLEAN, 'a boolean').value[0] !== 0
}

/** Bits of a BIT STRING, most significant first. */
export function bits(n: Node): boolean[] {
  const v = expect(n, TAG.BIT_STRING, 'a bit string').value
  const unused = v[0] ?? 0
  const out: boolean[] = []
  for (let i = 1; i < v.length; i++) for (let b = 7; b >= 0; b--) out.push(((v[i]! >> b) & 1) === 1)
  return out.slice(0, Math.max(0, out.length - unused))
}

const latin1 = new TextDecoder('latin1')
const utf8 = new TextDecoder('utf-8')

export function text(n: Node): string {
  switch (n.tag) {
    case TAG.UTF8:
      return utf8.decode(n.value)
    case TAG.BMP: {
      let s = ''
      for (let i = 0; i + 1 < n.value.length; i += 2) s += String.fromCharCode((n.value[i]! << 8) | n.value[i + 1]!)
      return s
    }
    case TAG.UNIVERSAL: {
      let s = ''
      for (let i = 0; i + 3 < n.value.length; i += 4)
        s += String.fromCodePoint(((n.value[i]! << 24) | (n.value[i + 1]! << 16) | (n.value[i + 2]! << 8) | n.value[i + 3]!) >>> 0)
      return s
    }
    default:
      return latin1.decode(n.value)
  }
}

/** UTCTime or GeneralizedTime as a Date (UTC). */
export function time(n: Node): Date {
  const s = latin1.decode(n.value)
  const m =
    n.tag === TAG.UTC_TIME ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(s) : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(s)
  if (!m) throw new DerError(`Unreadable time ${s}`)
  let year = Number(m[1])
  if (n.tag === TAG.UTC_TIME) year += year < 50 ? 2000 : 1900
  return new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)))
}
