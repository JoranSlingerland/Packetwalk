import { describe, expect, it } from 'vitest'
import { adjacentTool } from '@/lib/tool-keys'
import { tools } from '@/tools/registry'

const built = tools.filter((t) => t.component).map((t) => t.slug)

describe('adjacentTool', () => {
  it('moves through built tools in menu order', () => {
    expect(adjacentTool(built[0], 1)?.slug).toBe(built[1])
    expect(adjacentTool(built[1], -1)?.slug).toBe(built[0])
  })

  it('wraps around at both ends', () => {
    expect(adjacentTool(built.at(-1), 1)?.slug).toBe(built[0])
    expect(adjacentTool(built[0], -1)?.slug).toBe(built.at(-1))
  })

  it('starts at the first or last tool from the home page or a planned tool', () => {
    expect(adjacentTool(undefined, 1)?.slug).toBe(built[0])
    expect(adjacentTool('packet-walk', -1)?.slug).toBe(built.at(-1))
  })

  it('skips planned tools', () => {
    for (const slug of built) expect(adjacentTool(slug, 1)?.component).toBeDefined()
  })
})
