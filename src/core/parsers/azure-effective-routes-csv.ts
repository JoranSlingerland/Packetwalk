import Papa from 'papaparse'
import { parseCidrDetailed } from '../ip'
import {
  normalizeNextHopType,
  normalizeRouteSource,
  normalizeRouteState,
  type Route,
} from '../model/route'
import type { ParseResult, ParseWarning } from './types'

/**
 * Effective routes as downloaded from the Azure portal
 * (NIC > Effective routes > Download).
 */

type Column = 'source' | 'state' | 'prefixes' | 'nextHopType' | 'nextHopIp' | 'udrName'

const HEADER_ALIASES: Record<string, Column> = {
  source: 'source',
  state: 'state',
  addressprefixes: 'prefixes',
  addressprefix: 'prefixes',
  nexthoptype: 'nextHopType',
  nexthopipaddress: 'nextHopIp',
  nexthoptypeipaddress: 'nextHopIp',
  nexthopip: 'nextHopIp',
  userdefinedroutename: 'udrName',
}

const squashHeader = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '')

const isBlank = (s: string | undefined) => s === undefined || s.trim() === '' || s.trim() === '-'

/** Cheap check used by import detection: does this header row look like an effective-routes export? */
export function looksLikeEffectiveRoutesCsv(headerLine: string): boolean {
  const cols = new Set(headerLine.split(',').map((h) => HEADER_ALIASES[squashHeader(h)]))
  return cols.has('prefixes') && cols.has('nextHopType') && cols.has('source')
}

export function parseEffectiveRoutesCsv(text: string, originLabel = 'effective routes'): ParseResult<Route> {
  const warnings: ParseWarning[] = []
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' })
  for (const err of parsed.errors) warnings.push({ row: err.row === undefined ? undefined : err.row + 1, message: err.message })

  const [header, ...rows] = parsed.data
  if (!header) return { items: [], warnings: [...warnings, { message: 'File is empty' }] }

  const index: Partial<Record<Column, number>> = {}
  header.forEach((h, i) => {
    const col = HEADER_ALIASES[squashHeader(h)]
    if (col && index[col] === undefined) index[col] = i
  })
  if (index.prefixes === undefined || index.nextHopType === undefined) {
    return {
      items: [],
      warnings: [...warnings, { row: 1, message: 'Missing "Address Prefixes" or "Next Hop Type" column' }],
    }
  }

  const get = (row: string[], col: Column) => {
    const i = index[col]
    return i === undefined ? undefined : row[i]?.trim()
  }

  const items: Route[] = []
  rows.forEach((row, i) => {
    const rowNo = i + 2 // 1-based, after the header
    const prefixField = get(row, 'prefixes') ?? ''
    // One row can carry several prefixes (BGP, service endpoints).
    const prefixTexts = prefixField.split(/[\s,;]+/).filter(Boolean)
    if (prefixTexts.length === 0) {
      warnings.push({ row: rowNo, message: 'Row has no address prefix; skipped' })
      return
    }

    const nextHopRaw = get(row, 'nextHopType') ?? ''
    const nextHopType = normalizeNextHopType(nextHopRaw)
    if (nextHopType === 'Unknown') warnings.push({ row: rowNo, message: `Unknown next hop type "${nextHopRaw}"` })

    const sourceRaw = get(row, 'source') ?? ''
    const source = normalizeRouteSource(sourceRaw)
    if (source === 'Unknown') warnings.push({ row: rowNo, message: `Unknown route source "${sourceRaw}"` })

    const nextHopIp = get(row, 'nextHopIp')
    const udrName = get(row, 'udrName')

    for (const prefixText of prefixTexts) {
      try {
        const { cidr, hostBitsSet } = parseCidrDetailed(prefixText)
        if (hostBitsSet) warnings.push({ row: rowNo, message: `${prefixText} has host bits set; read as ${cidr.prefix} bits` })
        items.push({
          prefix: cidr,
          prefixText,
          nextHopType,
          nextHopIp: isBlank(nextHopIp) ? undefined : nextHopIp,
          source,
          state: normalizeRouteState(get(row, 'state')),
          name: isBlank(udrName) ? undefined : udrName,
          origin: `${originLabel} row ${rowNo}`,
        })
      } catch (e) {
        warnings.push({ row: rowNo, message: (e as Error).message })
      }
    }
  })

  return { items, warnings }
}
