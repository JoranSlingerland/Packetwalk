import { DerError, expect, integerBits, isContext, isUniversal, oid, parseDer, TAG, type Node } from './der'
import { CURVES, KEY_ALGS } from './oids'
import type { PublicKeyInfo } from './x509'

export interface PrivateKeyInfo {
  kind: 'private-key'
  /** RSA, EC, Ed25519 and so on. */
  algorithm: string
  bits?: number
  curve?: string
  curveOid?: string
  /** Normalised to PKCS#8, the form WebCrypto imports. */
  pkcs8: Uint8Array
  /** Where it came from: PKCS#8, PKCS#1 (RSA) or SEC1 (EC). */
  format: 'PKCS#8' | 'PKCS#1' | 'SEC1'
}

// DER builders, just enough to wrap PKCS#1 and SEC1 keys in PKCS#8.
function encodeLength(n: number): number[] {
  if (n < 0x80) return [n]
  const out: number[] = []
  for (let x = n; x > 0; x = Math.floor(x / 256)) out.unshift(x & 0xff)
  return [0x80 | out.length, ...out]
}
const tlv = (tag: number, ...parts: Uint8Array[]) => {
  const body = parts.reduce((a, p) => [...a, ...p], [] as number[])
  return new Uint8Array([tag, ...encodeLength(body.length), ...body])
}
function encodeOid(dotted: string): Uint8Array {
  const [a, b, ...rest] = dotted.split('.').map(Number)
  const out = [a! * 40 + b!]
  for (const n of rest) {
    const groups = [n & 0x7f]
    for (let x = Math.floor(n / 128); x > 0; x = Math.floor(x / 128)) groups.unshift((x & 0x7f) | 0x80)
    out.push(...groups)
  }
  return tlv(0x06, new Uint8Array(out))
}
const ZERO = tlv(0x02, new Uint8Array([0]))
const NULL = new Uint8Array([0x05, 0])

function pkcs8(algorithm: Uint8Array, key: Uint8Array) {
  return tlv(0x30, ZERO, tlv(0x30, algorithm), tlv(0x04, key))
}

function describe(alg: Node, key: Uint8Array): Pick<PrivateKeyInfo, 'algorithm' | 'bits' | 'curve' | 'curveOid'> {
  const id = oid(alg.children[0]!)
  const algorithm = KEY_ALGS[id] ?? id
  if (algorithm === 'RSA' || algorithm === 'RSA-PSS') return { algorithm, bits: integerBits(parseDer(key).children[1]!) }
  if (algorithm === 'EC') {
    let curveOid = isUniversal(alg.children[1], TAG.OID) ? oid(alg.children[1]) : undefined
    // SEC1 may carry the curve itself.
    const sec1 = parseDer(key)
    const inner = sec1.children.find((c) => isContext(c, 0))
    if (!curveOid && inner) curveOid = oid(inner.children[0]!)
    const curve = curveOid ? CURVES[curveOid] : undefined
    return { algorithm, curveOid, curve: curve?.name ?? curveOid, bits: curve?.bytes ? (curve.bytes === 66 ? 521 : curve.bytes * 8) : undefined }
  }
  if (algorithm === 'Ed25519' || algorithm === 'X25519') return { algorithm, bits: 256 }
  return { algorithm }
}

/** Reads a private key block. Encrypted keys are refused: Packetwalk never asks for a key's password. */
export function parsePrivateKey(label: string, der: Uint8Array): PrivateKeyInfo {
  if (label === 'ENCRYPTED PRIVATE KEY')
    throw new DerError('This key is encrypted. Packetwalk does not take passwords; decrypt it first (openssl pkey -in key.pem) if you want to check it here.')
  const root = expect(parseDer(der), TAG.SEQUENCE, 'a private key')
  if (label === 'RSA PRIVATE KEY') {
    const wrapped = pkcs8(new Uint8Array([...encodeOid('1.2.840.113549.1.1.1'), ...NULL]), der)
    return { kind: 'private-key', format: 'PKCS#1', pkcs8: wrapped, algorithm: 'RSA', bits: integerBits(root.children[1]!) }
  }
  if (label === 'EC PRIVATE KEY') {
    const curve = root.children.find((c) => isContext(c, 0))
    if (!curve) throw new DerError('This EC key does not say which curve it uses')
    const curveOid = oid(curve.children[0]!)
    const wrapped = pkcs8(new Uint8Array([...encodeOid('1.2.840.10045.2.1'), ...encodeOid(curveOid)]), der)
    const info = CURVES[curveOid]
    return {
      kind: 'private-key',
      format: 'SEC1',
      pkcs8: wrapped,
      algorithm: 'EC',
      curveOid,
      curve: info?.name ?? curveOid,
      bits: info?.bytes ? (info.bytes === 66 ? 521 : info.bytes * 8) : undefined,
    }
  }
  // PKCS#8: version, algorithm, the key as an OCTET STRING.
  const alg = expect(root.children[1], TAG.SEQUENCE, 'a key algorithm')
  const key = expect(root.children[2], TAG.OCTET_STRING, 'the key').value
  return { kind: 'private-key', format: 'PKCS#8', pkcs8: der, ...describe(alg, key) }
}

type Importable = { kind: 'rsa' } | { kind: 'ec'; curve: 'P-256' | 'P-384' | 'P-521' } | { kind: 'ed25519' }

function importable(algorithm: string, curveOid?: string): Importable | undefined {
  if (algorithm === 'RSA') return { kind: 'rsa' }
  if (algorithm === 'Ed25519') return { kind: 'ed25519' }
  const curve = algorithm === 'EC' && curveOid ? CURVES[curveOid]?.webCrypto : undefined
  return curve ? { kind: 'ec', curve } : undefined
}

const params = (i: Importable): RsaHashedImportParams | EcKeyImportParams | Algorithm =>
  i.kind === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } : i.kind === 'ec' ? { name: 'ECDSA', namedCurve: i.curve } : { name: 'Ed25519' }

/** The public half of a JWK, for comparing keys. */
const publicPart = (j: JsonWebKey) => JSON.stringify([j.kty, j.crv, j.n, j.e, j.x, j.y])

export type KeyMatch = 'match' | 'different' | 'unsupported'

/**
 * Does this private key belong to the certificate or request with this public
 * key? Runs in the browser with WebCrypto; the private key goes nowhere.
 */
export async function keyMatches(key: PrivateKeyInfo, pub: PublicKeyInfo): Promise<KeyMatch> {
  if (key.algorithm !== pub.algorithm || (key.curveOid && pub.curveOid && key.curveOid !== pub.curveOid)) return 'different'
  const kind = importable(key.algorithm, key.curveOid ?? pub.curveOid)
  if (!kind) return 'unsupported'
  try {
    const priv = await crypto.subtle.importKey('pkcs8', key.pkcs8 as BufferSource, params(kind), true, ['sign'])
    const pubKey = await crypto.subtle.importKey('spki', pub.spki as BufferSource, params(kind), true, ['verify'])
    const [a, b] = await Promise.all([crypto.subtle.exportKey('jwk', priv), crypto.subtle.exportKey('jwk', pubKey)])
    return publicPart(a) === publicPart(b) ? 'match' : 'different'
  } catch {
    return 'unsupported'
  }
}
