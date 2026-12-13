import { describe, expect, it } from 'vitest'
import { rfcHref, splitRfcs } from '@/lib/rfc-links'

describe('RFC links', () => {
  it("opens the RFC Editor's page", () => {
    expect(rfcHref(9293)).toBe('https://www.rfc-editor.org/rfc/rfc9293')
  })

  it('splits text into plain runs and RFC mentions', () => {
    expect(splitRfcs('RFC 792, RFC 1191 (path MTU)')).toEqual([{ rfc: 792, text: 'RFC 792' }, ', ', { rfc: 1191, text: 'RFC 1191' }, ' (path MTU)'])
    expect(splitRfcs('2 for IPv4. OSPFv3 (RFC 5340) does IPv6.')).toEqual(['2 for IPv4. OSPFv3 (', { rfc: 5340, text: 'RFC 5340' }, ') does IPv6.'])
  })

  it('leaves text without an RFC alone', () => {
    expect(splitRfcs('Microsoft docs')).toEqual(['Microsoft docs'])
    expect(splitRfcs('')).toEqual([])
    expect(splitRfcs('RFCs in general')).toEqual(['RFCs in general'])
  })
})
