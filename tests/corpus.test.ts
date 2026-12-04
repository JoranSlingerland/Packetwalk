import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatCidr, parseIp } from '@/core/ip'
import { lookupRoute } from '@/core/analyze/route-lookup'
import { parseEffectiveRoutesCsv } from '@/core/parsers/azure-effective-routes-csv'
import { parseArgRouteTables } from '@/core/parsers/arg-route-tables'

/**
 * Runs every case in tests/corpus/<format>/<case>/ against its expected.json.
 * Add a case by adding a folder; no code change needed for a known format.
 */

const corpusDir = join(import.meta.dirname, 'corpus')

interface EffectiveRoutesExpected {
  warnings: number
  routes: number
  active: number
  lookups: { destination: string; prefix: string | null; nextHopType?: string; nextHopIp?: string; source?: string }[]
}

interface ArgRouteTablesExpected {
  warnings: number
  tables: unknown[]
}

function casesOf<Expected>(format: string): { name: string; dir: string; input: string; expected: Expected }[] {
  const formatDir = join(corpusDir, format)
  if (!existsSync(formatDir)) return []
  return readdirSync(formatDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const dir = join(formatDir, d.name)
      const inputFile = readdirSync(dir).find((f) => f.startsWith('input.'))
      if (!inputFile) throw new Error(`${dir} has no input.* file`)
      return {
        name: d.name,
        dir,
        input: readFileSync(join(dir, inputFile), 'utf8'),
        expected: JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8')) as Expected,
      }
    })
}

describe('corpus: azure-effective-routes', () => {
  for (const c of casesOf<EffectiveRoutesExpected>('azure-effective-routes')) {
    describe(c.name, () => {
      const { items: routes, warnings } = parseEffectiveRoutesCsv(c.input, c.name)

      it('parses cleanly', () => {
        expect(warnings).toHaveLength(c.expected.warnings)
        expect(routes).toHaveLength(c.expected.routes)
        expect(routes.filter((r) => r.state === 'Active')).toHaveLength(c.expected.active)
      })

      for (const l of c.expected.lookups) {
        it(`routes ${l.destination} via ${l.prefix ?? 'nothing'}`, () => {
          const { winner } = lookupRoute(routes, parseIp(l.destination))
          if (l.prefix === null) {
            expect(winner).toBeUndefined()
            return
          }
          expect(winner && formatCidr(winner.prefix)).toBe(l.prefix)
          expect(winner?.nextHopType).toBe(l.nextHopType)
          expect(winner?.nextHopIp).toBe(l.nextHopIp)
          if (l.source) expect(winner?.source).toBe(l.source)
        })
      }
    })
  }
})

describe('corpus: arg-route-tables', () => {
  for (const c of casesOf<ArgRouteTablesExpected>('arg-route-tables')) {
    it(c.name, () => {
      const { items: tables, warnings } = parseArgRouteTables(c.input)
      expect(warnings).toHaveLength(c.expected.warnings)
      const actual = tables.map((t) => ({
        name: t.name,
        disableBgpRoutePropagation: t.disableBgpRoutePropagation,
        routes: t.routes.map((r) => ({
          name: r.name,
          prefix: formatCidr(r.prefix),
          nextHopType: r.nextHopType,
          ...(r.nextHopIp ? { nextHopIp: r.nextHopIp } : {}),
        })),
      }))
      expect(actual).toEqual(c.expected.tables)
    })
  }
})
