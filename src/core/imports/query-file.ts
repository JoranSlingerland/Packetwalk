/**
 * The Resource Graph queries in queries/*.kql, read from their text. Each
 * file starts with a comment header:
 *
 *   // Title: VNets and subnets
 *   // Feeds: Estate overlap check, Network planner
 *   // One row per subnet ...   (any further comment lines are notes)
 *
 * then the query. The columns of the result are read from the query's last
 * `project`, so the importer can tell a downloaded result by its columns.
 */

export interface QueryFile {
  /** The file name without .kql, e.g. "vnets". */
  id: string
  title: string
  feeds: string[]
  notes: string[]
  /** The Resource Graph table it reads: resources, networkresources, dnsresources ... */
  table: string
  /** The query without the header, ready to paste into Resource Graph Explorer. */
  query: string
  /** The result's column names, in order. */
  columns: string[]
  /** What each column holds, read from the expression that makes it. */
  kinds: Record<string, ColumnKind>
}

/**
 * text: tostring, tolower, substring and bare columns such as name;
 * bool: tobool; number: toint and tolong; json: anything else (nested
 * values: lists, objects), which a CSV download writes as JSON text.
 */
export type ColumnKind = 'text' | 'bool' | 'number' | 'json'

/** The kind an expression gives, from its outer function; iff takes its branches'. */
function kindOf(expr: string): ColumnKind {
  const e = expr.trim()
  // A bare column (name, id ...) is text; so is a column renamed from one.
  if (/^(tostring|tolower|toupper|substring|strcat)\s*\(/.test(e) || /^[A-Za-z_]\w*$/.test(e)) return 'text'
  if (/^tobool\s*\(/.test(e)) return 'bool'
  if (/^(toint|tolong|toreal|todouble)\s*\(/.test(e)) return 'number'
  const iff = /^iff\s*\((.*)\)$/s.exec(e)
  if (iff) {
    const [, then] = splitTopLevel(iff[1]!, ',')
    return then === undefined ? 'json' : kindOf(then)
  }
  return 'json'
}

/**
 * Each column's kind: from its last `column = expression` anywhere in the
 * query (a join's inner project included), else text for a bare column such
 * as name or resourceGroup.
 */
function columnKinds(code: string, columns: string[]): Record<string, ColumnKind> {
  const assignments = new Map<string, string>()
  const walk = (text: string) => {
    for (const stage of splitTopLevel(text, '|').map((s) => s.trim())) {
      const m = /^(project|extend)\s+([\s\S]*)$/.exec(stage)
      if (m)
        for (const item of splitTopLevel(m[2]!, ',')) {
          const a = /^\s*([A-Za-z_]\w*)\s*=(?!=)\s*([\s\S]+)$/.exec(item)
          if (a) assignments.set(a[1]!, a[2]!.trim())
        }
      // Subqueries in brackets, such as a join's right side.
      for (const inner of stage.match(/\(\s*(?:resources|networkresources|dnsresources)\b[\s\S]*\)/g) ?? []) walk(inner.slice(1, -1))
    }
  }
  walk(code)
  return Object.fromEntries(columns.map((c) => [c, assignments.has(c) ? kindOf(assignments.get(c)!) : 'text']))
}

/** Splits on a separator outside brackets and quotes. */
function splitTopLevel(text: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | undefined
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === quote) quote = undefined
    } else if (c === "'" || c === '"') quote = c
    else if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') depth--
    else if (c === sep && depth === 0) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

/** The column names a `project` clause gives: `a = expr` is a, a bare name is itself. */
export function projectColumns(clause: string): string[] {
  return splitTopLevel(clause, ',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => /^([A-Za-z_][\w]*)\s*(=|$)/.exec(item)?.[1] ?? '')
}

export function parseQueryFile(id: string, text: string): QueryFile {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  const header: string[] = []
  while (lines.length && /^\s*\/\//.test(lines[0]!)) header.push(lines.shift()!.replace(/^\s*\/\/\s?/, ''))
  const field = (name: string) =>
    header
      .find((h) => h.toLowerCase().startsWith(`${name.toLowerCase()}:`))
      ?.slice(name.length + 1)
      .trim()
  const title = field('Title') ?? id
  const feeds = (field('Feeds') ?? '')
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean)
  const notes = header.filter((h) => !/^(title|feeds):/i.test(h) && h.trim())
  const query = lines.join('\n').trim()

  // Line comments out, then the top-level pipe stages; the last project wins.
  const code = query.replace(/\/\/[^\n]*/g, '')
  const stages = splitTopLevel(code, '|').map((s) => s.trim())
  const table = /^[A-Za-z_]\w*/.exec(stages[0] ?? '')?.[0] ?? ''
  const project = stages.filter((s) => /^project\s/.test(s)).at(-1)
  const columns = project ? projectColumns(project.replace(/^project\s+/, '')) : []
  return { id, title, feeds, notes, table, query, columns, kinds: columnKinds(code, columns) }
}
