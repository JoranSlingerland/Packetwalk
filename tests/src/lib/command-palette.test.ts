import { describe, expect, it } from 'vitest'
import { matchTools } from '@/lib/command-palette'

describe('matchTools', () => {
  it('lists every tool, built ones first, for an empty query', () => {
    const all = matchTools('')
    expect(all[0]?.component).toBeDefined()
    expect(all.at(-1)?.component).toBeUndefined()
  })

  it('puts title matches first', () => {
    expect(matchTools('dns')[0]?.slug).toBe('dns')
    expect(matchTools('subnet')[0]?.slug).toBe('subnet')
  })

  it('needs every word, in any field', () => {
    expect(matchTools('route lookup').map((t) => t.slug)).toContain('route-lookup')
    expect(matchTools('zzz')).toEqual([])
  })
})
