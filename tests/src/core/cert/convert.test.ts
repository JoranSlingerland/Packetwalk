import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildPfx,
  buildPkcs7,
  certsPem,
  detectFile,
  keyEncryptedPem,
  keyPkcs8Pem,
  keyTraditionalPem,
  readFile,
  readPfx,
  readPkcs7,
  readText,
  type Material,
} from '@/core/cert/convert'
import { label, readPem } from '@/core/cert'

const dir = join(__dirname, '../../../corpus/certs')
const text = (name: string) => readFileSync(join(dir, name), 'utf8')
const bin = (name: string) => new Uint8Array(readFileSync(join(dir, name)))
const der = (name: string) => readPem(text(name))[0]!.der
const names = (m: Material) => m.certs.map((c) => label(c.cert))

const LEAF = der('leaf.pem')
const CHAIN = ['leaf.pem', 'intermediate.pem', 'root.pem'].map(der)

describe('reading', () => {
  it('tells PFX, PKCS#7 and PEM files apart', () => {
    expect(detectFile(bin('leaf-modern.pfx'))).toBe('pfx')
    expect(detectFile(readPem(text('chain.p7b'))[0]!.der)).toBe('pkcs7')
    expect(detectFile(bin('leaf.der'))).toBe('pem')
    expect(detectFile(bin('leaf.pem'))).toBe('pem')
  })

  it('opens a modern OpenSSL 3 PFX, keeping the certificates byte for byte', () => {
    const m = readPfx(bin('leaf-modern.pfx'), 'test')
    expect(m.certs.map((c) => c.der)).toEqual(CHAIN)
    expect(m.key).toMatchObject({ algorithm: 'EC', curve: 'P-256' })
    expect(m.friendlyName).toBe('leaf.example.test')
  })

  it('opens a legacy RC2/3DES PFX and an RSA one', () => {
    expect(readPfx(bin('leaf-legacy.pfx'), 'test').certs).toHaveLength(3)
    const rsa = readPfx(bin('intermediate-rsa.pfx'), 'test')
    expect(rsa.key).toMatchObject({ algorithm: 'RSA', bits: 2048 })
    expect(rsa.certs.map((c) => c.der)).toEqual([der('intermediate.pem'), der('root.pem')])
  })

  it('says when the password is wrong', () => {
    expect(() => readPfx(bin('leaf-modern.pfx'), 'nope')).toThrow(/Wrong password/)
  })

  it('reads PKCS#7 bundles, as a file or as PEM', () => {
    expect(readPkcs7(readPem(text('chain.p7b'))[0]!.der)).toEqual(CHAIN)
    expect(readText(text('chain.p7b'), '').certs.map((c) => c.der)).toEqual(CHAIN)
  })

  it('decrypts encrypted keys: PKCS#8 and old-style RSA PEM', () => {
    const plain = readText(text('leaf.key'), '').key!
    expect(readText(text('leaf.encrypted.key'), 'test').key!.pkcs8).toEqual(plain.pkcs8)
    expect(readText(text('intermediate.encrypted-legacy.key'), 'test').key).toMatchObject({ algorithm: 'RSA', bits: 2048 })
    expect(() => readText(text('leaf.encrypted.key'), '')).toThrow(/enter its password/)
    expect(() => readText(text('leaf.encrypted.key'), 'wrong')).toThrow(/Wrong password/)
  })

  it('orders a shuffled chain leaf first and drops duplicates', () => {
    const shuffled = [text('root.pem'), text('leaf.pem'), text('intermediate.pem'), text('leaf.pem')].join('')
    expect(names(readText(shuffled, ''))).toEqual(names(readText(text('chain.pem'), '')))
    expect(readText(shuffled, '').certs.map((c) => c.der)).toEqual(CHAIN)
  })

  it('reads a DER certificate file', () => {
    expect(readFile(bin('leaf.der'), '').certs[0]!.der).toEqual(LEAF)
  })
})

describe('writing', () => {
  const leaf = readText(text('leaf.pem') + text('intermediate.pem') + text('root.pem') + text('leaf.key'), '')

  for (const profile of ['modern', 'legacy'] as const) {
    it(`builds a ${profile} PFX that opens again with the same contents`, () => {
      const pfx = buildPfx(
        leaf.certs.map((c) => c.der),
        leaf.key,
        { password: 'p@ss wörd', profile, friendlyName: 'Web server 2026' },
      )
      const back = readPfx(pfx, 'p@ss wörd')
      expect(back.certs.map((c) => c.der)).toEqual(CHAIN)
      expect(back.key!.pkcs8).toEqual(leaf.key!.pkcs8)
      expect(back.friendlyName).toBe('Web server 2026')
      expect(() => readPfx(pfx, 'other')).toThrow(/Wrong password/)
    })
  }

  it('builds a PFX without a password, the way openssl -passout pass: does', () => {
    for (const profile of ['modern', 'legacy'] as const) {
      const back = readPfx(
        buildPfx(
          leaf.certs.map((c) => c.der),
          leaf.key,
          { password: '', profile },
        ),
        '',
      )
      expect(back.certs.map((c) => c.der)).toEqual(CHAIN)
      expect(back.key!.pkcs8).toEqual(leaf.key!.pkcs8)
    }
  })

  it('opens a passwordless PFX made by OpenSSL', () => {
    const m = readPfx(bin('leaf-nopass.pfx'), '')
    expect(m.certs).toHaveLength(1)
    expect(m.key).toMatchObject({ algorithm: 'EC' })
  })

  it('refuses an empty PFX', () => {
    expect(() => buildPfx([], undefined, { password: 'x', profile: 'modern' })).toThrow(/Nothing/)
  })

  it('builds a PKCS#7 bundle that reads back', () => {
    expect(readPkcs7(buildPkcs7(CHAIN))).toEqual(CHAIN)
  })

  it('writes keys as PKCS#8, PKCS#1, SEC1 with the curve, and encrypted', () => {
    expect(keyPkcs8Pem(leaf.key!)).toBe(text('leaf.key').replace(/\r/g, ''))
    expect(keyTraditionalPem(leaf.key!)).toBe(text('leaf.sec1.key').replace(/\r/g, ''))
    const rsa = readText(text('intermediate.key'), '').key!
    expect(keyTraditionalPem(rsa)).toBe(text('intermediate.key').replace(/\r/g, ''))
    expect(keyTraditionalPem(readText(text('ed25519.key'), '').key!)).toBeUndefined()
    const enc = keyEncryptedPem(leaf.key!, 'secret')
    expect(enc).toMatch(/^-----BEGIN ENCRYPTED PRIVATE KEY-----/)
    expect(readText(enc, 'secret').key!.pkcs8).toEqual(leaf.key!.pkcs8)
  })

  it('joins certificates into one PEM', () => {
    expect(certsPem(CHAIN)).toBe(text('chain.pem').replace(/\r/g, ''))
  })
})
