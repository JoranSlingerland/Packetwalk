import Papa from 'papaparse'
import type { ParseWarning } from '../parsers/types'
import type { QueryFile } from './query-file'

/**
 * Reading a query result someone downloaded: `az graph query -o json`
 * output ({ data: [...] }), a bare JSON array of rows, or the portal's CSV
 * download, where nested values arrive as JSON text in a cell. The result
 * is recognized by its columns and each value turned back into its kind.
 */

export type Row = Record<string, unknown>

export interface Table {
  format: 'json' | 'csv'
  columns: string[]
  rows: Row[]
}

export function readTable(text: string): { table: Table } | { error: string } {
  const body = text.replace(/^﻿/, '').trim()
  if (!body) return { error: 'The file is empty' }

  if (body.startsWith('{') || body.startsWith('[')) {
    let json: unknown
    try {
      json = JSON.parse(body)
    } catch (e) {
      return { error: `Not valid JSON: ${(e as Error).message}` }
    }
    const rows = Array.isArray(json) ? json : (json as { data?: unknown })?.data
    if (!Array.isArray(rows)) return { error: 'Expected a list of rows, or an object with a "data" list as az graph query writes it' }
    if (rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return { error: 'Every row should be an object of column values' }
    const columns = [...new Set((rows as Row[]).flatMap((r) => Object.keys(r)))]
    return { table: { format: 'json', columns, rows: rows as Row[] } }
  }

  const parsed = Papa.parse<Row>(body, { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() })
  const columns = (parsed.meta.fields ?? []).filter(Boolean)
  if (columns.length < 2) return { error: 'Not JSON, and not a CSV with a header row' }
  return { table: { format: 'csv', columns, rows: parsed.data } }
}

export interface QueryMatch {
  query: QueryFile
  /** Query columns the file lacks. */
  missing: string[]
}

/**
 * The query whose columns the file has, all of them (case ignored); extra
 * columns are fine. When several fit, the one with the most columns.
 * Without a fit, the closest query and what it misses, for the message.
 */
export function matchQuery(columns: string[], queries: QueryFile[]): { match: QueryMatch } | { closest?: QueryMatch } {
  const have = new Set(columns.map((c) => c.toLowerCase()))
  const scored = queries
    .map((query) => ({ query, missing: query.columns.filter((c) => !have.has(c.toLowerCase())) }))
    .sort((a, b) => a.missing.length - b.missing.length || b.query.columns.length - a.query.columns.length)
  const best = scored[0]
  if (best && best.missing.length === 0) return { match: best }
  // Only worth naming when most of its columns are there.
  return best && best.missing.length < best.query.columns.length / 2 ? { closest: best } : {}
}

/** A value as text: strings as they are, nested values as JSON. */
export function asText(v: unknown): string {
  if (v === undefined || v === null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v)
  return JSON.stringify(v) ?? ''
}

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

/**
 * Each query column under its own name and in its kind: text as a string
 * ("" when missing), bool and number as such or null, json parsed from
 * text. Values that don't fit are kept as they came, with a warning.
 */
export function normalizeRows(rows: Row[], query: QueryFile): { rows: Row[]; warnings: ParseWarning[] } {
  const warnings: ParseWarning[] = []
  const out = rows.map((raw, i) => {
    const rowNo = i + 1
    const byLower = new Map(Object.keys(raw).map((k) => [k.toLowerCase(), k]))
    const row: Row = {}
    for (const col of query.columns) {
      const key = byLower.get(col.toLowerCase())
      const v = key === undefined ? undefined : raw[key]
      const bad = (what: string) => {
        warnings.push({ row: rowNo, message: `${col}: expected ${what}, got ${JSON.stringify(v)}` })
        return v
      }
      switch (query.kinds[col]) {
        case 'bool':
          row[col] = isBlank(v)
            ? null
            : typeof v === 'boolean'
              ? v
              : typeof v === 'string' && /^(true|false)$/i.test(v.trim())
                ? v.trim().toLowerCase() === 'true'
                : bad('true or false')
          break
        case 'number':
          row[col] = isBlank(v) ? null : typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : bad('a number')
          break
        case 'json':
          if (isBlank(v)) row[col] = null
          else if (typeof v === 'string' && /^[[{]/.test(v.trim())) {
            try {
              row[col] = JSON.parse(v) as unknown
            } catch {
              row[col] = bad('JSON')
            }
          } else row[col] = v
          break
        default:
          row[col] = isBlank(v) ? '' : asText(v)
      }
    }
    return row
  })
  return { rows: out, warnings }
}

export interface ImportedFile {
  id: string
  /** The file name, or "pasted" for pasted text. */
  name: string
  queryId: string
  format: 'json' | 'csv'
  importedAt: string
  rows: Row[]
  warnings: ParseWarning[]
}

/** Reads, recognizes and normalizes one file. */
export function importFile(name: string, text: string, queries: QueryFile[], now = new Date()): { file: ImportedFile } | { error: string } {
  const read = readTable(text)
  if ('error' in read) return read
  const found = matchQuery(read.table.columns, queries)
  if (!('match' in found)) {
    const hint = found.closest
      ? ` It looks closest to "${found.closest.query.title}", which also needs ${found.closest.missing.join(', ')}.`
      : ' Run one of the queries on the Resource Graph queries page and import its result.'
    return { error: `Not a result of a known query: its columns are ${read.table.columns.join(', ')}.${hint}` }
  }
  const { rows, warnings } = normalizeRows(read.table.rows, found.match.query)
  return {
    file: {
      id: globalThis.crypto.randomUUID(),
      name,
      queryId: found.match.query.id,
      format: read.table.format,
      importedAt: now.toISOString(),
      rows,
      warnings,
    },
  }
}
