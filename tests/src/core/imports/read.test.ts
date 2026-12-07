import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'
import { asText, importFile, matchQuery, normalizeRows, readTable, type Row } from '@/core/imports'
import { QUERIES } from '@/tools/queries/library'

const exportsDir = join(import.meta.dirname, '../../../corpus/estate/exports')
const exportText = (id: string) => readFileSync(join(exportsDir, `${id}.json`), 'utf8')
const exportRows = (id: string) => (JSON.parse(exportText(id)) as { data: Row[] }).data

/** The rows as a CSV download writes them: nested values as JSON text, booleans as True/False, missing as empty. */
function toCsv(rows: Row[], columns: string[]) {
  const cell = (v: unknown) => (typeof v === 'boolean' ? (v ? 'True' : 'False') : asText(v))
  return Papa.unparse({ fields: columns, data: rows.map((r) => columns.map((c) => cell(r[c]))) })
}

const imported = (name: string, text: string) => {
  const r = importFile(name, text, QUERIES, new Date('2026-12-07T12:00:00Z'))
  if ('error' in r) throw new Error(r.error)
  return r.file
}

describe('importing the estate exports', () => {
  for (const q of QUERIES) {
    describe(`query ${q.id}`, () => {
      const json = imported(`${q.id}.json`, exportText(q.id))

      it('recognizes az graph query JSON, without warnings', () => {
        expect(json).toMatchObject({ queryId: q.id, format: 'json', warnings: [] })
        expect(json.rows).toHaveLength(exportRows(q.id).length)
      })

      it('keeps the values, with missing text as ""', () => {
        const expected = exportRows(q.id).map((r) => Object.fromEntries(q.columns.map((c) => [c, q.kinds[c] === 'text' && r[c] === null ? '' : r[c]])))
        expect(json.rows).toEqual(expected)
      })

      it('reads a bare array the same', () => {
        expect(imported('bare.json', JSON.stringify(exportRows(q.id))).rows).toEqual(json.rows)
      })

      it('reads the CSV download the same', () => {
        const csv = imported(`${q.id}.csv`, `﻿${toCsv(exportRows(q.id), q.columns)}`)
        expect(csv).toMatchObject({ queryId: q.id, format: 'csv', warnings: [] })
        expect(csv.rows).toEqual(json.rows)
      })
    })
  }
})

describe('readTable', () => {
  it('says what is wrong with a file it cannot read', () => {
    expect(readTable('  ')).toEqual({ error: 'The file is empty' })
    expect(readTable('{"data": 3}')).toMatchObject({ error: expect.stringContaining('"data" list') })
    expect(readTable('[1, 2]')).toMatchObject({ error: expect.stringContaining('object') })
    expect(readTable('{oops')).toMatchObject({ error: expect.stringContaining('Not valid JSON') })
    expect(readTable('just some words')).toMatchObject({ error: expect.stringContaining('header row') })
  })
})

describe('matchQuery', () => {
  const nsgs = QUERIES.find((q) => q.id === 'nsgs')!

  it('ignores case and extra columns', () => {
    const r = matchQuery([...nsgs.columns.map((c) => c.toUpperCase()), 'myOwnColumn'], QUERIES)
    expect('match' in r && r.match.query.id).toBe('nsgs')
  })

  it('names the closest query and what it misses', () => {
    const r = matchQuery(
      nsgs.columns.filter((c) => c !== 'defaultRules'),
      QUERIES,
    )
    expect(r).toEqual({ closest: { query: nsgs, missing: ['defaultRules'] } })
  })

  it('names nothing for unrelated columns', () => {
    expect(matchQuery(['a', 'b', 'c'], QUERIES)).toEqual({})
  })
})

describe('importFile', () => {
  it('explains an unknown file', () => {
    const r = importFile('mine.csv', 'nsg,nsgId,resourceGroup,subscriptionId,location,rules,subnets,nics\nx,y,z,s,l,[],[],[]', QUERIES)
    expect(r).toMatchObject({ error: expect.stringContaining('closest to "NSGs with rules and attachments", which also needs defaultRules') })
  })

  it('warns about values of the wrong kind, row by row, and keeps them', () => {
    const q = QUERIES.find((x) => x.id === 'peerings')!
    const row = Object.fromEntries(q.columns.map((c) => [c, '']))
    const { rows, warnings } = normalizeRows(
      [
        { ...row, allowGatewayTransit: 'maybe' },
        { ...row, remoteAddressSpace: '[broken' },
      ],
      q,
    )
    expect(warnings).toEqual([
      { row: 1, message: 'allowGatewayTransit: expected true or false, got "maybe"' },
      { row: 2, message: 'remoteAddressSpace: expected JSON, got "[broken"' },
    ])
    expect(rows[0]!.allowGatewayTransit).toBe('maybe')
  })
})
