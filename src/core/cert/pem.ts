// Turns pasted text or a dropped file into the DER blocks inside it.

export interface PemBlock {
  /** The PEM label, e.g. CERTIFICATE; "DER" for raw binary or bare base64. */
  label: string
  der: Uint8Array
}

const PEM = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[\s\r\n]/g, '')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw new Error('Not valid base64')
  const bin = atob(clean)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function toBase64(der: Uint8Array): string {
  let bin = ''
  for (const b of der) bin += String.fromCharCode(b)
  return btoa(bin)
}

export function toPem(label: string, der: Uint8Array): string {
  const lines = toBase64(der).match(/.{1,64}/g) ?? []
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`
}

/**
 * The PEM blocks in some text. Text with no PEM markers is read as one bare
 * base64 DER block, the way certificates are sometimes pasted from JSON or a portal.
 */
export function readPem(text: string): PemBlock[] {
  const blocks: PemBlock[] = []
  for (const m of text.matchAll(PEM)) {
    // Encrypted PEM keeps headers like "Proc-Type:" before the base64.
    const body = m[2]!.replace(/^[A-Za-z-]+:.*$/gm, '')
    blocks.push({ label: m[1]!, der: fromBase64(body) })
  }
  if (blocks.length > 0) return blocks
  const bare = text.trim()
  if (bare && /^[A-Za-z0-9+/=\s]+$/.test(bare)) return [{ label: 'DER', der: fromBase64(bare) }]
  return []
}

/** A dropped file: PEM text when it looks like text, else binary DER. */
export function readFileBytes(bytes: Uint8Array): PemBlock[] {
  // DER always starts with a SEQUENCE (0x30); PEM and base64 are printable text.
  if (bytes[0] === 0x30) return [{ label: 'DER', der: bytes }]
  return readPem(new TextDecoder().decode(bytes))
}
