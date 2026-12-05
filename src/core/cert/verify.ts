import { hex, parseDer } from './der'
import { CURVES } from './oids'
import { equalBytes, type Certificate, type CertificateRequest } from './x509'

export type SignatureCheck = 'valid' | 'invalid' | 'unsupported'

/** An ECDSA signature in DER (r, s) as the fixed-width r‖s WebCrypto wants. */
function ecdsaRaw(der: Uint8Array, size: number): Uint8Array {
  const [r, s] = parseDer(der).children
  const fit = (v: Uint8Array) => {
    let x = v
    while (x.length > size && x[0] === 0) x = x.subarray(1)
    const out = new Uint8Array(size)
    out.set(x, size - x.length)
    return out
  }
  const out = new Uint8Array(size * 2)
  out.set(fit(r!.value), 0)
  out.set(fit(s!.value), size)
  return out
}

/** Checks that `signer`'s key made the signature on `item` (a certificate, or a request signing itself). */
export async function checkSignature(item: Certificate | CertificateRequest, signer: Pick<Certificate, 'publicKey'>): Promise<SignatureCheck> {
  const alg = item.signatureAlgorithm
  const key = signer.publicKey
  // A key of another type can't have made this signature.
  const family = alg.name.startsWith('ECDSA') ? 'EC' : alg.name.startsWith('RSA') || alg.name.endsWith('with RSA') ? 'RSA' : alg.name
  if (family !== key.algorithm && !(family === 'RSA' && key.algorithm === 'RSA-PSS')) return 'invalid'
  try {
    if (key.algorithm === 'RSA' && alg.hash && alg.name.endsWith('with RSA') && alg.hash !== 'MD5') {
      const k = await crypto.subtle.importKey('spki', key.spki as BufferSource, { name: 'RSASSA-PKCS1-v1_5', hash: alg.hash }, false, ['verify'])
      return (await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, item.signature as BufferSource, item.signed as BufferSource)) ? 'valid' : 'invalid'
    }
    if (key.algorithm === 'EC' && alg.hash && alg.name.startsWith('ECDSA')) {
      const curve = key.curveOid ? CURVES[key.curveOid] : undefined
      if (!curve?.webCrypto || !curve.bytes) return 'unsupported'
      const k = await crypto.subtle.importKey('spki', key.spki as BufferSource, { name: 'ECDSA', namedCurve: curve.webCrypto }, false, ['verify'])
      const ok = await crypto.subtle.verify(
        { name: 'ECDSA', hash: alg.hash },
        k,
        ecdsaRaw(item.signature, curve.bytes) as BufferSource,
        item.signed as BufferSource,
      )
      return ok ? 'valid' : 'invalid'
    }
    if (key.algorithm === 'Ed25519' && alg.name === 'Ed25519') {
      const k = await crypto.subtle.importKey('spki', key.spki as BufferSource, { name: 'Ed25519' }, false, ['verify'])
      return (await crypto.subtle.verify('Ed25519', k, item.signature as BufferSource, item.signed as BufferSource)) ? 'valid' : 'invalid'
    }
    return 'unsupported'
  } catch {
    return 'unsupported'
  }
}

export interface ChainLink {
  /** Index of the certificate in the list that issued this one, if it's there. */
  issuer?: number
  signature?: SignatureCheck
}

/**
 * For each certificate, which other one in the list issued it: the subject
 * matches its issuer name (and key IDs, when both have them) and the signature checks out.
 */
export async function linkChain(certs: Certificate[]): Promise<ChainLink[]> {
  return Promise.all(
    certs.map(async (c, i): Promise<ChainLink> => {
      if (c.selfIssued) return { issuer: i, signature: await checkSignature(c, c) }
      const candidates = certs
        .map((p, j) => ({ p, j }))
        .filter(
          ({ p, j }) => j !== i && equalBytes(p.subject.raw, c.issuer.raw) && (!c.authorityKeyId || !p.subjectKeyId || c.authorityKeyId === p.subjectKeyId),
        )
      for (const { p, j } of candidates) {
        const signature = await checkSignature(c, p)
        if (signature !== 'invalid') return { issuer: j, signature }
      }
      return candidates[0] ? { issuer: candidates[0].j, signature: 'invalid' } : {}
    }),
  )
}

/** SHA-1 and SHA-256 fingerprints, as colon-separated hex. */
export async function fingerprints(der: Uint8Array): Promise<{ sha1: string; sha256: string }> {
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-1', der as BufferSource), crypto.subtle.digest('SHA-256', der as BufferSource)])
  return { sha1: hex(new Uint8Array(a), ':'), sha256: hex(new Uint8Array(b), ':') }
}
