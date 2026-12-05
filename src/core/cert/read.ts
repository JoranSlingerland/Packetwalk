import { parsePrivateKey, type PrivateKeyInfo } from './keys'
import type { PemBlock } from './pem'
import { parseCertificate, parseRequest, type Certificate, type CertificateRequest } from './x509'

export interface Unreadable {
  kind: 'error'
  label: string
  message: string
}

export type CertItem = Certificate | CertificateRequest | PrivateKeyInfo | Unreadable

const CERT_LABELS = new Set(['CERTIFICATE', 'X509 CERTIFICATE', 'TRUSTED CERTIFICATE'])
const REQUEST_LABELS = new Set(['CERTIFICATE REQUEST', 'NEW CERTIFICATE REQUEST'])

function readOne(b: PemBlock): CertItem {
  if (CERT_LABELS.has(b.label)) return parseCertificate(b.der)
  if (REQUEST_LABELS.has(b.label)) return parseRequest(b.der)
  if (b.label.endsWith('PRIVATE KEY')) return parsePrivateKey(b.label, b.der)
  if (b.label === 'DER') {
    for (const read of [parseCertificate, parseRequest, (d: Uint8Array) => parsePrivateKey('PRIVATE KEY', d)]) {
      try {
        return read(b.der)
      } catch {
        // try the next kind
      }
    }
    throw new Error('Not a certificate, certificate request or private key')
  }
  throw new Error(`${b.label} blocks aren't supported here`)
}

/** Every block read as a certificate, request or key; a bad block becomes an error item and the rest still read. */
export function readItems(blocks: PemBlock[]): CertItem[] {
  return blocks.map((b) => {
    try {
      return readOne(b)
    } catch (e) {
      return { kind: 'error', label: b.label, message: (e as Error).message }
    }
  })
}
