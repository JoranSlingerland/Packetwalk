/**
 * Links "RFC 9293" mentions to the RFC Editor's page for that RFC. Plain
 * links: nothing is sent unless the user opens one.
 */

export const rfcHref = (n: number) => `https://www.rfc-editor.org/rfc/rfc${n}`

export type RfcPart = string | { rfc: number; text: string }

/** Splits text into plain runs and RFC mentions, in order. */
export function splitRfcs(text: string): RfcPart[] {
  const parts: RfcPart[] = []
  let last = 0
  for (const m of text.matchAll(/\bRFC ?(\d{1,5})\b/g)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    parts.push({ rfc: Number(m[1]), text: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}
