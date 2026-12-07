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

  it('starts at the first or last tool from the home page or an unknown slug', () => {
    expect(adjacentTool(undefined, 1)?.slug).toBe(built[0])
    expect(adjacentTool('not-a-tool', -1)?.slug).toBe(built.at(-1))
  })

  it('treats a planned tool like an unknown one, and never lands on it', () => {
    const [a, b] = tools.filter((t) => t.component)
    const list = [a!, { ...b!, slug: 'planned', component: undefined }, b!]
    expect(adjacentTool('planned', 1, list)?.slug).toBe(a!.slug)
    expect(adjacentTool(a!.slug, 1, list)?.slug).toBe(b!.slug)
  })

  it('skips planned tools', () => {
    for (const slug of built) expect(adjacentTool(slug, 1)?.component).toBeDefined()
  })
})
