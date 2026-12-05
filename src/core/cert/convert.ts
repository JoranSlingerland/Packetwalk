// Certificate and key conversions: PFX/PKCS#12 in and out, PKCS#7 bundles,
// encrypted keys, chain ordering and key formats. node-forge does the
// password-based encryption; the PFX and PKCS#7 structures are built here, so
// EC and Ed25519 keys and certificates work as well as RSA.
import forge from 'node-forge'
import { parsePrivateKey, type PrivateKeyInfo } from './keys'
import { readFileBytes, readPem, toPem } from './pem'
import { equalBytes, parseCertificate, type Certificate } from './x509'

const asn1 = forge.asn1
const pki = forge.pki
const { CONTEXT_SPECIFIC: CTX, UNIVERSAL: U } = asn1.Class
const T = asn1.Type
/** Context tag [0]: forge types tag numbers with its universal Type enum, where 0 is NONE. */
const TAG0 = T.NONE

const raw = (b: Uint8Array) => forge.util.binary.raw.encode(b)
const bytes = (s: string) => forge.util.binary.raw.decode(s)
const toDer = (o: forge.asn1.Asn1) => bytes(asn1.toDer(o).getBytes())
const fromDer = (b: Uint8Array) => asn1.fromDer(raw(b))
const oid = (o: string) => asn1.create(U, T.OID, false, asn1.oidToDer(o).getBytes())
const seq = (...items: (forge.asn1.Asn1 | undefined)[]) =>
  asn1.create(
    U,
    T.SEQUENCE,
    true,
    items.filter((x): x is forge.asn1.Asn1 => !!x),
  )
const octets = (s: string) => asn1.create(U, T.OCTETSTRING, false, s)
const explicit0 = (inner: forge.asn1.Asn1) => asn1.create(CTX, TAG0, true, [inner])
const int = (n: number) => asn1.create(U, T.INTEGER, false, asn1.integerToDer(n).getBytes())

const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  encryptedData: '1.2.840.113549.1.7.6',
  certBag: '1.2.840.113549.1.12.10.1.3',
  shroudedKeyBag: '1.2.840.113549.1.12.10.1.2',
  x509: '1.2.840.113549.1.9.22.1',
  friendlyName: '1.2.840.113549.1.9.20',
  localKeyId: '1.2.840.113549.1.9.21',
  sha1: '1.3.14.3.2.26',
  sha256: '2.16.840.1.101.3.4.2.1',
}

export class ConvertError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConvertError'
  }
}

export interface CertEntry {
  der: Uint8Array
  cert: Certificate
}

export interface Material {
  /** Leaf first, then up the chain, when the names link up. */
  certs: CertEntry[]
  key?: PrivateKeyInfo
  friendlyName?: string
  /** Things worth knowing about what was read. */
  notes: string[]
}

export type InputKind = 'pfx' | 'pkcs7' | 'pem'

// --- Reading ---

/** What a dropped file is, from its first bytes. */
export function detectFile(b: Uint8Array): InputKind {
  if (b[0] !== 0x30) return 'pem'
  try {
    const top = fromDer(b)
    const kids = top.value as forge.asn1.Asn1[]
    if (kids[0]?.type === T.INTEGER && toNumber(kids[0]) === 3 && kids[1]?.type === T.SEQUENCE) return 'pfx'
    if (kids[0]?.type === T.OID && asn1.derToOid(kids[0].value as string) === OID.signedData) return 'pkcs7'
  } catch {
    // not DER we know; read it as a certificate or key below
  }
  return 'pem'
}

const toNumber = (n: forge.asn1.Asn1) => asn1.derToInteger(n.value as string)

function entry(der: Uint8Array): CertEntry {
  return { der, cert: parseCertificate(der) }
}

/** The certificates in a PKCS#7 (.p7b) bundle. */
export function readPkcs7(der: Uint8Array): Uint8Array[] {
  const top = fromDer(der).value as forge.asn1.Asn1[]
  if (asn1.derToOid(top[0]!.value as string) !== OID.signedData) throw new ConvertError('Not a PKCS#7 certificate bundle')
  const signed = ((top[1]!.value as forge.asn1.Asn1[])[0]!.value as forge.asn1.Asn1[]) ?? []
  const certs = signed.find((n) => n.tagClass === CTX && n.type === TAG0)
  return ((certs?.value as forge.asn1.Asn1[]) ?? []).map(toDer)
}

/**
 * Opens a PFX. forge would turn RSA certificates and keys into its own objects
 * and drop the rest; making that fail keeps every one as its original DER.
 */
export function readPfx(der: Uint8Array, password: string): Material {
  const origCert = pki.certificateFromAsn1
  const origKey = pki.privateKeyFromAsn1
  let p12: forge.pkcs12.Pkcs12Pfx
  try {
    pki.certificateFromAsn1 = () => {
      throw new Error('keep DER')
    }
    pki.privateKeyFromAsn1 = () => {
      throw new Error('keep DER')
    }
    p12 = forge.pkcs12.pkcs12FromAsn1(fromDer(der), false, password)
  } catch (e) {
    const msg = (e as Error).message
    if (/password|MAC|decrypt/i.test(msg)) throw new ConvertError('Wrong password, or the file is damaged')
    throw new ConvertError(`Can't open this PFX: ${msg}`)
  } finally {
    pki.certificateFromAsn1 = origCert
    pki.privateKeyFromAsn1 = origKey
  }
  const bags = p12.safeContents.flatMap((sc) => sc.safeBags)
  const notes: string[] = []
  const certs: Uint8Array[] = []
  let key: PrivateKeyInfo | undefined
  let friendlyName: string | undefined
  for (const bag of bags) {
    const asn = (bag as { asn1?: forge.asn1.Asn1 }).asn1
    if (!asn) continue
    if (bag.type === pki.oids.certBag) certs.push(toDer(asn))
    else if (bag.type === pki.oids.pkcs8ShroudedKeyBag || bag.type === pki.oids.keyBag) {
      if (key) notes.push('The file holds more than one key; only the first is used')
      else key = parsePrivateKey('PRIVATE KEY', toDer(asn))
    }
    friendlyName ??= bag.attributes?.friendlyName?.[0]
  }
  if (certs.length === 0 && !key) throw new ConvertError('The PFX opened but holds no certificates or keys')
  return { certs: orderChain(certs.map(entry)), key, friendlyName, notes }
}

const PEM_BLOCK = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g

/** Certificates and a key from pasted PEM, decrypting an encrypted key with the password. */
export function readText(text: string, password: string): Material {
  const notes: string[] = []
  const certs: Uint8Array[] = []
  const keys: PrivateKeyInfo[] = []
  const blocks = [...text.matchAll(PEM_BLOCK)]
  const add = (label: string, der: Uint8Array, whole: string) => {
    if (label === 'CERTIFICATE' || label === 'X509 CERTIFICATE' || label === 'TRUSTED CERTIFICATE') certs.push(der)
    else if (label === 'PKCS7') certs.push(...readPkcs7(der))
    else if (label === 'ENCRYPTED PRIVATE KEY') keys.push(decryptPkcs8(der, password))
    else if (label.endsWith('PRIVATE KEY') && /Proc-Type:\s*4,ENCRYPTED/.test(whole)) keys.push(decryptLegacy(label, whole, password))
    else if (label.endsWith('PRIVATE KEY')) keys.push(parsePrivateKey(label, der))
    else if (label.includes('CERTIFICATE REQUEST')) notes.push('A certificate request was skipped: it isn’t part of a certificate or PFX')
    else notes.push(`A ${label} block was skipped`)
  }
  if (blocks.length > 0) {
    for (const m of blocks) {
      const [block] = readPem(m[0])
      add(m[1]!, block!.der, m[0])
    }
  } else {
    for (const b of readPem(text)) addDer(b.der, certs, keys)
  }
  if (keys.length > 1) notes.push('More than one key was given; only the first is used')
  return { certs: orderChain(dedupe(certs).map(entry)), key: keys[0], notes }
}

/** A dropped file of any kind we read. */
export function readFile(b: Uint8Array, password: string): Material {
  const kind = detectFile(b)
  if (kind === 'pfx') return readPfx(b, password)
  if (kind === 'pkcs7') return { certs: orderChain(readPkcs7(b).map(entry)), notes: [] }
  if (b[0] === 0x30) {
    const certs: Uint8Array[] = []
    const keys: PrivateKeyInfo[] = []
    addDer(b, certs, keys)
    return { certs: certs.map(entry), key: keys[0], notes: [] }
  }
  return readText(new TextDecoder().decode(b), password)
}

function addDer(der: Uint8Array, certs: Uint8Array[], keys: PrivateKeyInfo[]) {
  try {
    parseCertificate(der)
    certs.push(der)
    return
  } catch {
    // maybe a key
  }
  try {
    keys.push(parsePrivateKey('PRIVATE KEY', der))
  } catch {
    throw new ConvertError('Not a certificate, key, PFX or PKCS#7 bundle')
  }
}

function decryptPkcs8(der: Uint8Array, password: string): PrivateKeyInfo {
  if (!password) throw new ConvertError('The key is encrypted: enter its password')
  let info: forge.asn1.Asn1 | null
  try {
    info = pki.decryptPrivateKeyInfo(fromDer(der), password)
  } catch (e) {
    throw new ConvertError(`Can't decrypt the key: ${(e as Error).message}`)
  }
  if (!info) throw new ConvertError('Wrong password for the encrypted key')
  return parsePrivateKey('PRIVATE KEY', toDer(info))
}

function decryptLegacy(label: string, pem: string, password: string): PrivateKeyInfo {
  if (!password) throw new ConvertError('The key is encrypted: enter its password')
  if (label !== 'RSA PRIVATE KEY')
    throw new ConvertError(`Old-style encrypted ${label} isn’t supported: run "openssl pkey -in key.pem -out key-plain.pem" first`)
  const key = pki.decryptRsaPrivateKey(pem, password)
  if (!key) throw new ConvertError('Wrong password for the encrypted key')
  return parsePrivateKey('PRIVATE KEY', toDer(pki.wrapRsaPrivateKey(pki.privateKeyToAsn1(key))))
}

function dedupe(list: Uint8Array[]): Uint8Array[] {
  return list.filter((d, i) => list.findIndex((o) => equalBytes(o, d)) === i)
}

const selfSigned = (c: Certificate) => c.subject.text === c.issuer.text

/** Leaf first, each followed by its issuer, by name; anything that doesn't link goes last. */
export function orderChain(entries: CertEntry[]): CertEntry[] {
  const list = entries.filter((e, i) => entries.findIndex((o) => equalBytes(o.der, e.der)) === i)
  const issues = (a: CertEntry, b: CertEntry) => a !== b && a.cert.subject.text === b.cert.issuer.text && !selfSigned(b.cert)
  const leaves = list.filter((c) => !list.some((o) => issues(c, o)))
  const out: CertEntry[] = []
  for (const leaf of leaves) {
    let at: CertEntry | undefined = leaf
    while (at && !out.includes(at)) {
      out.push(at)
      const current: CertEntry = at
      at = selfSigned(current.cert) ? undefined : list.find((o) => issues(o, current))
    }
  }
  return [...out, ...list.filter((c) => !out.includes(c))]
}

// --- Writing ---

export type PfxProfile = 'modern' | 'legacy'

export const PFX_PROFILES: Record<PfxProfile, { label: string; detail: string }> = {
  modern: { label: 'AES-256, SHA-256', detail: 'The current OpenSSL default. Current Windows, macOS, Java and Azure read it.' },
  legacy: { label: 'TripleDES, SHA-1', detail: 'For older Windows and Java versions that can’t read AES-encrypted PFX files.' },
}

const ITERATIONS = 2048

function encOptions(profile: PfxProfile) {
  return profile === 'modern'
    ? { algorithm: 'aes256' as const, prfAlgorithm: 'sha256', count: ITERATIONS, saltSize: 8 }
    : { algorithm: '3des' as const, count: ITERATIONS, saltSize: 8 }
}

/** Encrypts some ASN.1 with a password and returns the algorithm and ciphertext. */
function encrypt(obj: forge.asn1.Asn1, password: string, profile: PfxProfile): { alg: forge.asn1.Asn1; data: string } {
  const out = pki.encryptPrivateKeyInfo(obj, password, encOptions(profile) as Parameters<typeof pki.encryptPrivateKeyInfo>[2]).value as forge.asn1.Asn1[]
  return { alg: out[0]!, data: out[1]!.value as string }
}

// forge writes BMPString values as UTF-16 itself.
const bmp = (s: string) => asn1.create(U, T.BMPSTRING, false, s)

/**
 * A PFX with the certificates (leaf first) and the key, both encrypted with the password, and a MAC.
 * An empty password gives the "no password" PFX that `openssl pkcs12 -passout pass:` writes.
 */
export function buildPfx(
  certs: Uint8Array[],
  key: PrivateKeyInfo | undefined,
  opts: { password: string; profile: PfxProfile; friendlyName?: string },
): Uint8Array {
  if (certs.length === 0 && !key) throw new ConvertError('Nothing to put in the PFX')
  const attrs: forge.asn1.Asn1[] = []
  if (key && certs[0]) {
    const id = forge.md.sha1.create().update(raw(certs[0])).digest().getBytes()
    attrs.push(seq(oid(OID.localKeyId), asn1.create(U, T.SET, true, [octets(id)])))
  }
  if (opts.friendlyName?.trim()) attrs.push(seq(oid(OID.friendlyName), asn1.create(U, T.SET, true, [bmp(opts.friendlyName.trim())])))
  const bagAttrs = attrs.length > 0 ? asn1.create(U, T.SET, true, attrs) : undefined

  const contents: forge.asn1.Asn1[] = []
  if (certs.length > 0) {
    const bags = certs.map((c, i) => seq(oid(OID.certBag), explicit0(seq(oid(OID.x509), explicit0(octets(raw(c))))), i === 0 ? bagAttrs : undefined))
    const { alg, data } = encrypt(seq(...bags), opts.password, opts.profile)
    contents.push(seq(oid(OID.encryptedData), explicit0(seq(int(0), seq(oid(OID.data), alg, asn1.create(CTX, TAG0, false, data))))))
  }
  if (key) {
    const { alg, data } = encrypt(fromDer(key.pkcs8), opts.password, opts.profile)
    const keyBag = seq(oid(OID.shroudedKeyBag), explicit0(seq(alg, octets(data))), bagAttrs)
    contents.push(seq(oid(OID.data), explicit0(octets(asn1.toDer(seq(keyBag)).getBytes()))))
  }
  const authSafe = asn1.toDer(seq(...contents)).getBytes()

  const md = opts.profile === 'modern' ? forge.md.sha256.create() : forge.md.sha1.create()
  const salt = forge.random.getBytesSync(8)
  const macKey = forge.pkcs12.generateKey(opts.password, forge.util.createBuffer(salt), 3, ITERATIONS, md.digestLength, md)
  const hmac = forge.hmac.create()
  hmac.start(opts.profile === 'modern' ? 'sha256' : 'sha1', macKey.getBytes())
  hmac.update(authSafe)
  const macData = seq(
    seq(seq(oid(opts.profile === 'modern' ? OID.sha256 : OID.sha1), asn1.create(U, T.NULL, false, '')), octets(hmac.digest().getBytes())),
    octets(salt),
    int(ITERATIONS),
  )
  return toDer(seq(int(3), seq(oid(OID.data), explicit0(octets(authSafe))), macData))
}

/** A certificates-only PKCS#7 bundle (.p7b), as Windows and IIS take for a chain. */
export function buildPkcs7(certs: Uint8Array[]): Uint8Array {
  const signed = seq(
    int(1),
    asn1.create(U, T.SET, true, []),
    seq(oid(OID.data)),
    asn1.create(CTX, TAG0, true, certs.map(fromDer)),
    asn1.create(U, T.SET, true, []),
  )
  return toDer(seq(oid(OID.signedData), explicit0(signed)))
}

export const certsPem = (certs: Uint8Array[]) => certs.map((c) => toPem('CERTIFICATE', c)).join('')

/** The key as PKCS#8, the form most tools take today. */
export const keyPkcs8Pem = (key: PrivateKeyInfo) => toPem('PRIVATE KEY', key.pkcs8)

/** The key in its older algorithm-specific form: PKCS#1 for RSA, SEC1 for EC; undefined for others. */
export function keyTraditionalPem(key: PrivateKeyInfo): string | undefined {
  const info = fromDer(key.pkcs8).value as forge.asn1.Asn1[]
  const inner = info[2]!.value as string
  if (key.algorithm === 'RSA') return toPem('RSA PRIVATE KEY', bytes(inner))
  if (key.algorithm !== 'EC') return undefined
  // OpenSSL's SEC1 keys name their curve; PKCS#8 keeps it outside, so put it back.
  const ec = asn1.fromDer(inner)
  const parts = ec.value as forge.asn1.Asn1[]
  if (!parts.some((p) => p.tagClass === CTX && p.type === TAG0)) {
    const curve = (info[1]!.value as forge.asn1.Asn1[])[1]
    if (curve) parts.splice(2, 0, explicit0(curve))
  }
  return toPem('EC PRIVATE KEY', toDer(ec))
}

/** The key as encrypted PKCS#8 (AES-256-CBC, PBKDF2 with HMAC-SHA256). */
export function keyEncryptedPem(key: PrivateKeyInfo, password: string): string {
  if (!password) throw new ConvertError('Enter a password to encrypt the key with')
  const enc = pki.encryptPrivateKeyInfo(fromDer(key.pkcs8), password, {
    algorithm: 'aes256',
    prfAlgorithm: 'sha256',
    count: ITERATIONS,
    saltSize: 16,
  })
  return toPem('ENCRYPTED PRIVATE KEY', toDer(enc))
}

export { readFileBytes }
