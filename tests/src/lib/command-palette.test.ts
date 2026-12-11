import { describe, expect, it } from 'vitest'
import { matchTools } from '@/lib/command-palette'
import { tools } from '@/tools/registry'

describe('matchTools', () => {
  it('lists every tool, built ones first, for an empty query', () => {
    const all = matchTools('')
    expect(all).toHaveLength(tools.length)
    // Built tools first: sorting by "has no component" changes nothing.
    const order = all.map((t) => t.slug)
    expect([...all].sort((x, y) => Number(!x.component) - Number(!y.component)).map((t) => t.slug)).toEqual(order)
  })

  it('puts title matches first', () => {
    expect(matchTools('dns')[0]?.slug).toBe('dns')
    expect(matchTools('subnet')[0]?.slug).toBe('subnet')
  })

  it('still finds renamed tools by their old names', () => {
    const first = (q: string) => matchTools(q)[0]?.slug
    expect(first('what is this ip')).toBe('what-is')
    expect(first('port checker')).toBe('port-check')
    expect(first('private endpoint helper')).toBe('private-endpoints')
    expect(first('service tag lookup')).toBe('service-tags')
    expect(first('nsg evaluator')).toBe('nsg')
    expect(matchTools('imports').map((t) => t.slug)).toContain('imports')
  })

  it('needs every word, in any field', () => {
    expect(matchTools('route lookup').map((t) => t.slug)).toContain('route-lookup')
    expect(matchTools('zzz')).toEqual([])
  })
})
