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
  return { id, title, feeds, notes, table, query, columns }
}
