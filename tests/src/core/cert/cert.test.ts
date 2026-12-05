import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkSignature,
  coversHost,
  fingerprints,
  keyMatches,
  label,
  linkChain,
  readFileBytes,
  readItems,
  readPem,
  toPem,
  type Certificate,
  type CertificateRequest,
  type PrivateKeyInfo,
} from '@/core/cert'

const dir = join(__dirname, '../../../corpus/certs')
const file = (name: string) => readFileSync(join(dir, name), 'utf8')
const items = (name: string) => readItems(readPem(file(name)))
const cert = (name: string) => items(name)[0] as Certificate
const key = (name: string) => items(name)[0] as PrivateKeyInfo

describe('certificate decoding', () => {
  it('reads a server certificate with all the usual extensions', () => {
    const c = cert('leaf.pem')
    expect(c.kind).toBe('certificate')
    expect(c.version).toBe(3)
    expect(label(c)).toBe('www.example.test')
    expect(c.subject.text).toBe('CN=www.example.test')
    expect(c.issuer.text).toBe('CN=Packetwalk Test Issuing CA 1, O=Packetwalk Test, C=NL')
    expect(c.publicKey).toMatchObject({ algorithm: 'EC', curve: 'P-256', bits: 256 })
    expect(c.signatureAlgorithm.name).toBe('SHA-256 with RSA')
    expect(c.altNames).toEqual([
      { type: 'DNS', value: 'www.example.test' },
      { type: 'DNS', value: 'example.test' },
      { type: 'DNS', value: '*.api.example.test' },
      { type: 'IP', value: '203.0.113.10' },
      { type: 'IP', value: '2001:db8::10' },
    ])
    expect(c.isCa).toBe(false)
    expect(c.keyUsage).toEqual(['Digital signature'])
    expect(c.extendedKeyUsage).toEqual(['TLS server', 'TLS client'])
    expect(c.ocsp).toEqual(['http://ocsp.example.test'])
    expect(c.caIssuers).toEqual(['http://pki.example.test/issuing1.cer'])
    expect(c.crl).toEqual(['http://pki.example.test/issuing1.crl'])
    expect(c.policies).toEqual(['Domain validated (DV)'])
    expect(c.selfIssued).toBe(false)
    expect(c.notAfter.getTime() - c.notBefore.getTime()).toBe(397 * 86_400_000)
    expect(c.extensions.find((e) => e.name === 'Basic constraints')).toMatchObject({ critical: true, values: ['Not a certificate authority'] })
    expect(c.serial).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2})*$/)
  })

  it('reads CA certificates, path length and key types', () => {
    const root = cert('root.pem')
    expect(root).toMatchObject({ selfIssued: true, isCa: true, publicKey: { algorithm: 'EC', curve: 'P-384', bits: 384 } })
    expect(root.signatureAlgorithm.name).toBe('ECDSA with SHA-384')
    expect(root.keyUsage).toEqual(['Certificate signing', 'CRL signing'])
    const int = cert('intermediate.pem')
    expect(int).toMatchObject({ isCa: true, pathLength: 0, publicKey: { algorithm: 'RSA', bits: 2048 } })
    expect(int.authorityKeyId).toBeDefined()
    expect(cert('leaf.pem').authorityKeyId).toBe(int.subjectKeyId)
    expect(cert('ed25519.pem').publicKey).toMatchObject({ algorithm: 'Ed25519', bits: 256 })
  })

  it('reads a certificate request with its requested names', () => {
    const r = items('request.csr')[0] as CertificateRequest
    expect(r.kind).toBe('request')
    expect(r.subject.text).toBe('emailAddress=pki@example.test, CN=csr.example.test, OU=Networking, O=Packetwalk Test, ST=Utrecht, C=NL')
    expect(r.altNames.map((a) => a.value)).toEqual(['csr.example.test', 'alt.example.test'])
    expect(r.publicKey).toMatchObject({ algorithm: 'RSA', bits: 2048 })
  })

  it('reads chains, DER files, bare base64 and survives a bad block', () => {
    expect(items('chain.pem').map((i) => (i as Certificate).subject.attrs.at(-1)?.value)).toEqual([
      'www.example.test',
      'Packetwalk Test Issuing CA 1',
      'Packetwalk Test Root CA',
    ])
    const der = new Uint8Array(readFileSync(join(dir, 'leaf.der')))
    expect(readItems(readFileBytes(der))[0]).toMatchObject({ kind: 'certificate', serial: cert('leaf.pem').serial })
    const bare = file('leaf.pem').replace(/-----[A-Z ]+-----/g, '')
    expect(readItems(readPem(bare))[0]).toMatchObject({ kind: 'certificate' })
    expect(toPem('CERTIFICATE', der).trim()).toBe(file('leaf.pem').trim().replace(/\r\n/g, '\n'))
    const broken = readItems(readPem(`-----BEGIN CERTIFICATE-----\nMIIBAAAA\n-----END CERTIFICATE-----\n${file('root.pem')}`))
    expect(broken.map((i) => i.kind)).toEqual(['error', 'certificate'])
  })

  it('matches host names the way browsers do', () => {
    const c = cert('leaf.pem')
    expect(coversHost(c, 'www.example.test')).toBe(true)
    expect(coversHost(c, 'WWW.EXAMPLE.TEST.')).toBe(true)
    expect(coversHost(c, 'v1.api.example.test')).toBe(true)
    expect(coversHost(c, 'a.b.api.example.test')).toBe(false)
    expect(coversHost(c, 'api.example.test')).toBe(false)
    expect(coversHost(c, 'mail.example.test')).toBe(false)
    expect(coversHost(c, '203.0.113.10')).toBe(true)
    expect(coversHost(c, '2001:db8::10')).toBe(true)
    expect(coversHost(c, '203.0.113.11')).toBe(false)
  })
})

describe('keys and signatures', () => {
  it('reads private keys in PKCS#8, PKCS#1 and SEC1', () => {
    expect(key('leaf.key')).toMatchObject({ format: 'PKCS#8', algorithm: 'EC', curve: 'P-256' })
    expect(key('leaf.sec1.key')).toMatchObject({ format: 'SEC1', algorithm: 'EC', curve: 'P-256' })
    expect(key('intermediate.key')).toMatchObject({ format: 'PKCS#1', algorithm: 'RSA', bits: 2048 })
    expect(key('ed25519.key')).toMatchObject({ format: 'PKCS#8', algorithm: 'Ed25519' })
    expect(readItems([{ label: 'ENCRYPTED PRIVATE KEY', der: new Uint8Array([0x30, 0]) }])[0]).toMatchObject({
      kind: 'error',
      message: expect.stringMatching(/encrypted/),
    })
  })

  it('tells whether a private key belongs to a certificate', async () => {
    expect(await keyMatches(key('leaf.key'), cert('leaf.pem').publicKey)).toBe('match')
    expect(await keyMatches(key('leaf.sec1.key'), cert('leaf.pem').publicKey)).toBe('match')
    expect(await keyMatches(key('intermediate.key'), cert('intermediate.pem').publicKey)).toBe('match')
    expect(await keyMatches(key('ed25519.key'), cert('ed25519.pem').publicKey)).toBe('match')
    expect(await keyMatches(key('other.key'), (items('request.csr')[0] as CertificateRequest).publicKey)).toBe('match')
    expect(await keyMatches(key('other.key'), cert('intermediate.pem').publicKey)).toBe('different')
    expect(await keyMatches(key('leaf.key'), cert('root.pem').publicKey)).toBe('different')
  })

  it('checks signatures and links a chain in any order', async () => {
    const [leaf, int, root] = items('chain.pem') as Certificate[]
    expect(await checkSignature(leaf!, int!)).toBe('valid')
    expect(await checkSignature(int!, root!)).toBe('valid')
    expect(await checkSignature(leaf!, root!)).toBe('invalid')
    expect(await checkSignature(cert('ed25519.pem'), cert('ed25519.pem'))).toBe('valid')
    expect(await checkSignature(items('request.csr')[0] as CertificateRequest, items('request.csr')[0] as CertificateRequest)).toBe('valid')
    expect(await linkChain([root!, leaf!, int!])).toEqual([
      { issuer: 0, signature: 'valid' },
      { issuer: 2, signature: 'valid' },
      { issuer: 0, signature: 'valid' },
    ])
    expect(await linkChain([leaf!])).toEqual([{}])
  })

  it('computes fingerprints', async () => {
    const der = new Uint8Array(readFileSync(join(dir, 'leaf.der')))
    const { createHash } = await import('node:crypto')
    const f = await fingerprints(der)
    expect(f.sha256.replace(/:/g, '')).toBe(createHash('sha256').update(der).digest('hex').toUpperCase())
    expect(f.sha1.replace(/:/g, '')).toBe(createHash('sha1').update(der).digest('hex').toUpperCase())
  })
})
