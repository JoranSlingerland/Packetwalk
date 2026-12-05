import { formatIp } from '../ip'
import {
  bits,
  bool,
  DerError,
  expect,
  hex,
  integerBits,
  integerHex,
  isContext,
  isUniversal,
  oid,
  parseDer,
  parseInner,
  smallInteger,
  TAG,
  text,
  time,
  type Node,
} from './der'
import { AIA_METHODS, CURVES, EXT_KEY_USAGE, EXTENSIONS, KEY_ALGS, KEY_USAGE, NAME_ATTRS, POLICIES, SIGNATURE_ALGS } from './oids'

export interface NameAttr {
  oid: string
  /** Short name like CN or O; the OID when unknown. */
  type: string
  value: string
}

export interface DistinguishedName {
  attrs: NameAttr[]
  /** "CN=…, O=…, C=…", most specific first. */
  text: string
  /** The encoded name, for exact issuer/subject comparison. */
  raw: Uint8Array
}

export interface PublicKeyInfo {
  /** RSA, EC, Ed25519 and so on; the OID when unknown. */
  algorithm: string
  bits?: number
  curve?: string
  /** The whole SubjectPublicKeyInfo, as WebCrypto imports it. */
  spki: Uint8Array
  /** The key bytes inside it. */
  key: Uint8Array
  /** For EC: the curve OID; WebCrypto needs the curve name to import the key. */
  curveOid?: string
}

export interface AltName {
  type: 'DNS' | 'IP' | 'Email' | 'URI' | 'Directory' | 'Other'
  value: string
}

export interface Extension {
  oid: string
  name: string
  critical: boolean
  /** One line per value, in plain words. */
  values: string[]
}

export interface SignatureInfo {
  oid: string
  name: string
  hash?: string
}

interface Common {
  der: Uint8Array
  subject: DistinguishedName
  publicKey: PublicKeyInfo
  signatureAlgorithm: SignatureInfo
  /** The signed part and the signature, to check who signed it. */
  signed: Uint8Array
  signature: Uint8Array
  extensions: Extension[]
  altNames: AltName[]
}

export interface Certificate extends Common {
  kind: 'certificate'
  version: number
  serial: string
  issuer: DistinguishedName
  notBefore: Date
  notAfter: Date
  isCa?: boolean
  pathLength?: number
  keyUsage: string[]
  extendedKeyUsage: string[]
  subjectKeyId?: string
  authorityKeyId?: string
  ocsp: string[]
  caIssuers: string[]
  crl: string[]
  policies: string[]
  /** Subject and issuer are the same name: a root, or a self-signed certificate. */
  selfIssued: boolean
}

export interface CertificateRequest extends Common {
  kind: 'request'
}

const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
export { equalBytes }

function name(n: Node): DistinguishedName {
  const seq = expect(n, TAG.SEQUENCE, 'a name')
  const attrs: NameAttr[] = []
  for (const rdn of seq.children) {
    for (const atv of expect(rdn, TAG.SET, 'a name part').children) {
      const id = oid(atv.children[0]!)
      const v = atv.children[1]
      attrs.push({ oid: id, type: NAME_ATTRS[id] ?? id, value: v ? text(v) : '' })
    }
  }
  const textName = [...attrs]
    .reverse()
    .map((a) => `${a.type}=${a.value}`)
    .join(', ')
  return { attrs, text: textName, raw: seq.raw }
}

function signatureAlgorithm(n: Node): SignatureInfo {
  const id = oid(expect(n, TAG.SEQUENCE, 'an algorithm').children[0]!)
  const known = SIGNATURE_ALGS[id]
  if (id === '1.2.840.113549.1.1.10') return { oid: id, name: `RSA-PSS${pssHash(n) ? ` with ${pssHash(n)}` : ''}`, hash: pssHash(n) }
  return { oid: id, name: known?.name ?? id, hash: known?.hash }
}

const HASHES: Record<string, string> = {
  '1.3.14.3.2.26': 'SHA-1',
  '2.16.840.1.101.3.4.2.1': 'SHA-256',
  '2.16.840.1.101.3.4.2.2': 'SHA-384',
  '2.16.840.1.101.3.4.2.3': 'SHA-512',
}

/** RSA-PSS keeps its hash in the parameters; the default is SHA-1. */
function pssHash(alg: Node): string | undefined {
  const params = alg.children[1]
  if (!isUniversal(params, TAG.SEQUENCE)) return 'SHA-1'
  const hashField = params.children.find((c) => isContext(c, 0))
  if (!hashField) return 'SHA-1'
  return HASHES[oid(hashField.children[0]!.children[0]!)]
}

function publicKeyInfo(n: Node): PublicKeyInfo {
  const seq = expect(n, TAG.SEQUENCE, 'a public key')
  const alg = expect(seq.children[0], TAG.SEQUENCE, 'a key algorithm')
  const id = oid(alg.children[0]!)
  const bitString = expect(seq.children[1], TAG.BIT_STRING, 'the key bits')
  const key = bitString.value.subarray(1)
  const algorithm = KEY_ALGS[id] ?? id
  const info: PublicKeyInfo = { algorithm, spki: seq.raw, key }
  if (algorithm === 'RSA' || algorithm === 'RSA-PSS') {
    const rsa = parseInner(bitString)
    info.bits = integerBits(rsa.children[0]!)
  } else if (algorithm === 'EC') {
    const params = alg.children[1]
    if (isUniversal(params, TAG.OID)) {
      info.curveOid = oid(params)
      const curve = CURVES[info.curveOid]
      info.curve = curve?.name ?? info.curveOid
      if (curve?.bytes) info.bits = curve.bytes === 66 ? 521 : curve.bytes * 8
    }
  } else if (algorithm === 'Ed25519' || algorithm === 'X25519') info.bits = 256
  else if (algorithm === 'Ed448') info.bits = 456
  else if (algorithm === 'X448') info.bits = 448
  return info
}

function generalName(n: Node): AltName {
  switch (n.tag) {
    case 1:
      return { type: 'Email', value: text(n) }
    case 2:
      return { type: 'DNS', value: text(n) }
    case 4:
      return { type: 'Directory', value: name(n.children[0]!).text }
    case 6:
      return { type: 'URI', value: text(n) }
    case 7: {
      const v = n.value
      const ip = (b: Uint8Array) => formatIp({ version: b.length === 4 ? 4 : 6, value: BigInt(`0x${hex(b)}`) })
      if (v.length === 4 || v.length === 16) return { type: 'IP', value: ip(v) }
      // Name constraints carry an address and a mask.
      const half = v.length / 2
      const prefix = [...v.subarray(half)].reduce((sum, b) => sum + popcount(b), 0)
      return { type: 'IP', value: `${ip(v.subarray(0, half))}/${prefix}` }
    }
    default:
      return { type: 'Other', value: `[${n.tag}] ${hex(n.value, ':')}` }
  }
}

const popcount = (b: number) => {
  let c = 0
  for (let x = b; x; x &= x - 1) c++
  return c
}

const generalNames = (n: Node) => expect(n, TAG.SEQUENCE, 'a list of names').children.map(generalName)

const altText = (a: AltName) => `${a.type}: ${a.value}`

interface ExtensionFacts {
  altNames: AltName[]
  isCa?: boolean
  pathLength?: number
  keyUsage: string[]
  extendedKeyUsage: string[]
  subjectKeyId?: string
  authorityKeyId?: string
  ocsp: string[]
  caIssuers: string[]
  crl: string[]
  policies: string[]
}

function extensions(list: Node): { extensions: Extension[]; facts: ExtensionFacts } {
  const facts: ExtensionFacts = { altNames: [], keyUsage: [], extendedKeyUsage: [], ocsp: [], caIssuers: [], crl: [], policies: [] }
  const out: Extension[] = []
  for (const ext of expect(list, TAG.SEQUENCE, 'extensions').children) {
    const id = oid(ext.children[0]!)
    const critical = isUniversal(ext.children[1], TAG.BOOLEAN) ? bool(ext.children[1]) : false
    const octets = expect(ext.children[ext.children.length - 1], TAG.OCTET_STRING, 'an extension value')
    let values: string[]
    try {
      values = extensionValues(id, octets, facts)
    } catch {
      values = [`Unreadable: ${hex(octets.value.subarray(0, 32), ':')}${octets.value.length > 32 ? '…' : ''}`]
    }
    out.push({ oid: id, name: EXTENSIONS[id] ?? id, critical, values })
  }
  return { extensions: out, facts }
}

function extensionValues(id: string, octets: Node, f: ExtensionFacts): string[] {
  const inner = () => parseInner(octets)
  switch (id) {
    case '2.5.29.17':
      f.altNames = generalNames(inner())
      return f.altNames.map(altText)
    case '2.5.29.18':
      return generalNames(inner()).map(altText)
    case '2.5.29.19': {
      const seq = inner()
      f.isCa = isUniversal(seq.children[0], TAG.BOOLEAN) ? bool(seq.children[0]) : false
      const len = seq.children.find((c) => isUniversal(c, TAG.INTEGER))
      if (len) f.pathLength = smallInteger(len)
      return [
        f.isCa
          ? `Certificate authority${f.pathLength !== undefined ? `, up to ${f.pathLength} CA${f.pathLength === 1 ? '' : 's'} below it` : ''}`
          : 'Not a certificate authority',
      ]
    }
    case '2.5.29.15':
      f.keyUsage = bits(inner())
        .map((on, i) => (on ? KEY_USAGE[i] : undefined))
        .filter((x): x is string => !!x)
      return f.keyUsage
    case '2.5.29.37':
      f.extendedKeyUsage = inner().children.map((c) => {
        const o = oid(c)
        return EXT_KEY_USAGE[o] ?? o
      })
      return f.extendedKeyUsage
    case '2.5.29.14':
      f.subjectKeyId = hex(inner().value, ':')
      return [f.subjectKeyId]
    case '2.5.29.35': {
      const values: string[] = []
      for (const c of inner().children) {
        if (isContext(c, 0)) {
          f.authorityKeyId = hex(c.value, ':')
          values.push(`Key ID ${f.authorityKeyId}`)
        } else if (c.cls === 2 && c.tag === 1) values.push(...c.children.map((g) => `Issuer ${altText(generalName(g))}`))
        else if (c.cls === 2 && c.tag === 2) values.push(`Issuer serial ${hex(c.value, ':')}`)
      }
      return values
    }
    case '1.3.6.1.5.5.7.1.1':
      return inner().children.map((ad) => {
        const method = AIA_METHODS[oid(ad.children[0]!)]
        const where = generalName(ad.children[1]!)
        if (method === 'OCSP' && where.type === 'URI') f.ocsp.push(where.value)
        if (method === 'CA issuers' && where.type === 'URI') f.caIssuers.push(where.value)
        return `${method ?? oid(ad.children[0]!)}: ${where.value}`
      })
    case '2.5.29.31': {
      const values: string[] = []
      for (const dp of inner().children) {
        const point = dp.children.find((c) => isContext(c, 0))
        const full = point?.children.find((c) => isContext(c, 0))
        for (const g of full?.children ?? []) {
          const n = generalName(g)
          if (n.type === 'URI') f.crl.push(n.value)
          values.push(n.value)
        }
      }
      return values
    }
    case '2.5.29.32':
      return inner().children.map((p) => {
        const o = oid(p.children[0]!)
        f.policies.push(POLICIES[o] ?? o)
        return POLICIES[o] ? `${POLICIES[o]} (${o})` : o
      })
    case '1.3.6.1.4.1.11129.2.4.2': {
      // An OCTET STRING holding a TLS-encoded list: 2-byte total length, then 2-byte length per SCT.
      const v = inner().value
      let count = 0
      for (let p = 2; p + 2 <= v.length;) {
        p += 2 + ((v[p]! << 8) | v[p + 1]!)
        count++
      }
      return [`${count} signed certificate timestamp${count === 1 ? '' : 's'} from CT logs`]
    }
    case '1.3.6.1.5.5.7.1.24':
      return inner().children.map((c) => (smallInteger(c) === 5 ? 'OCSP must-staple' : `TLS extension ${smallInteger(c)}`))
    default:
      return [`${octets.value.length} bytes`]
  }
}

/** Reads an X.509 certificate from DER. */
export function parseCertificate(der: Uint8Array): Certificate {
  const root = expect(parseDer(der), TAG.SEQUENCE, 'a certificate')
  const [tbs, sigAlg, sig] = root.children
  expect(tbs, TAG.SEQUENCE, 'the signed certificate data')
  const fields = [...tbs!.children]
  let version = 1
  if (isContext(fields[0], 0)) version = smallInteger(fields.shift()!.children[0]!) + 1
  const serial = integerHex(fields.shift()!)
  fields.shift() // the signature algorithm again, inside the signed part
  const issuer = name(fields.shift()!)
  const validity = expect(fields.shift(), TAG.SEQUENCE, 'the validity period')
  const subject = name(fields.shift()!)
  const publicKey = publicKeyInfo(fields.shift()!)
  const extField = fields.find((c) => isContext(c, 3))
  const { extensions: exts, facts } = extField ? extensions(extField.children[0]!) : extensions(parseDer(new Uint8Array([0x30, 0])))
  return {
    kind: 'certificate',
    der,
    version,
    serial,
    issuer,
    subject,
    notBefore: time(validity.children[0]!),
    notAfter: time(validity.children[1]!),
    publicKey,
    signatureAlgorithm: signatureAlgorithm(sigAlg!),
    signed: tbs!.raw,
    signature: expect(sig, TAG.BIT_STRING, 'the signature').value.subarray(1),
    extensions: exts,
    ...facts,
    selfIssued: equalBytes(issuer.raw, subject.raw),
  }
}

/** Reads a PKCS#10 certificate signing request from DER. */
export function parseRequest(der: Uint8Array): CertificateRequest {
  const root = expect(parseDer(der), TAG.SEQUENCE, 'a certificate request')
  const [info, sigAlg, sig] = root.children
  const [, subjectNode, spki, attrs] = expect(info, TAG.SEQUENCE, 'the request data').children
  let exts: Extension[] = []
  let altNames: AltName[] = []
  for (const attr of isContext(attrs, 0) ? attrs.children : []) {
    if (oid(attr.children[0]!) !== '1.2.840.113549.1.9.14') continue
    const r = extensions(attr.children[1]!.children[0]!)
    exts = r.extensions
    altNames = r.facts.altNames
  }
  return {
    kind: 'request',
    der,
    subject: name(subjectNode!),
    publicKey: publicKeyInfo(spki!),
    signatureAlgorithm: signatureAlgorithm(sigAlg!),
    signed: info!.raw,
    signature: expect(sig, TAG.BIT_STRING, 'the signature').value.subarray(1),
    extensions: exts,
    altNames,
  }
}

export const commonName = (n: DistinguishedName) => [...n.attrs].reverse().find((a) => a.type === 'CN')?.value

/** A short label: the common name, else the first alternative name, else the whole subject. */
export const label = (c: Certificate | CertificateRequest) => commonName(c.subject) ?? c.altNames[0]?.value ?? (c.subject.text || '(no subject)')

/** Does a certificate cover this host name or address? Wildcards match one label, as browsers do. */
export function coversHost(c: Pick<Certificate, 'altNames' | 'subject'>, host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '')
  const ips = c.altNames.filter((a) => a.type === 'IP').map((a) => a.value.toLowerCase())
  if (/^[\d.]+$/.test(h) || h.includes(':')) return ips.includes(h)
  const dns = c.altNames.filter((a) => a.type === 'DNS').map((a) => a.value.toLowerCase())
  // Only without DNS names do clients still look at the common name.
  const names = dns.length > 0 ? dns : [commonName(c.subject)?.toLowerCase()].filter((x): x is string => !!x)
  return names.some((n) => {
    if (n === h) return true
    if (!n.startsWith('*.')) return false
    const rest = n.slice(2)
    const dot = h.indexOf('.')
    return dot > 0 && h.slice(dot + 1) === rest
  })
}

export { DerError }
