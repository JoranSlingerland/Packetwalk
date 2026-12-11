import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { groupColor, redirects, toolGroups, tools } from '@/tools/registry'

const root = new URL('../../../src/tools/', import.meta.url)

/** The folder each tool's page lives in, read from the registry's lazy imports. */
function folders(): Map<string, string> {
  const source = readFileSync(new URL('registry.tsx', root), 'utf8')
  const found = new Map<string, string>()
  for (const m of source.matchAll(/slug: '([^']+)'[\s\S]*?import\('\.\/([^/]+)\//g)) found.set(m[1]!, m[2]!)
  return found
}

/** Whether any file in the folder talks to the lookup server. */
function usesLookupServer(folder: string): boolean {
  const dir = new URL(`${folder}/`, root)
  return readdirSync(dir).some((f) => /\.tsx?$/.test(f) && readFileSync(new URL(f, dir), 'utf8').includes("from '@/lib/online'"))
}

describe('tool registry', () => {
  it('gives each tool its own address', () => {
    const slugs = tools.map((t) => t.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(new Set(tools.map((t) => t.title)).size).toBe(tools.length)
  })

  it('puts every tool in a listed group, and leaves no group empty', () => {
    for (const t of tools) expect(toolGroups).toContain(t.group)
    for (const g of toolGroups) {
      expect(tools.some((t) => t.group === g)).toBe(true)
      expect(groupColor[g]).toMatch(/^var\(--pair-/)
    }
  })

  it('sends every old address to a tool that exists, without hiding one', () => {
    const slugs = new Set(tools.map((t) => t.slug))
    for (const r of redirects) {
      expect(slugs.has(r.to)).toBe(true)
      expect(slugs.has(r.from)).toBe(false)
    }
    expect(new Set(redirects.map((r) => r.from)).size).toBe(redirects.length)
  })

  it('marks exactly the tools that can use online lookups', () => {
    const where = folders()
    expect(where.size).toBe(tools.length)
    const problems = tools.map((t) => ({ slug: t.slug, marked: !!t.online, uses: usesLookupServer(where.get(t.slug)!) })).filter((t) => t.marked !== t.uses)
    expect(problems).toEqual([])
  })
})
