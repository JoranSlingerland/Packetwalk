import { describe, expect, it } from 'vitest'
import { fromRipeRdap, ripeDbHref, ripestatHref } from '@/lib/ripe-links'

describe('RIPE links', () => {
  it('opens RIPEstat and the RIPE Database on the resource', () => {
    expect(ripestatHref('193.0.0.0/21')).toBe('https://stat.ripe.net/resource/193.0.0.0/21')
    expect(ripestatHref('AS3333')).toBe('https://stat.ripe.net/resource/AS3333')
    expect(ripeDbHref('2001:67c:2e8::/48')).toBe('https://apps.db.ripe.net/db-web-ui/query?searchtext=2001%3A67c%3A2e8%3A%3A%2F48')
  })

  it("knows an RDAP answer from RIPE NCC's registry from the others", () => {
    expect(fromRipeRdap('rdap.db.ripe.net')).toBe(true)
    expect(fromRipeRdap('rdap.arin.net')).toBe(false)
    expect(fromRipeRdap('notripe.net.example')).toBe(false)
    expect(fromRipeRdap(undefined)).toBe(false)
  })
})
