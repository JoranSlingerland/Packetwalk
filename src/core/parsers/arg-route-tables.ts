import { parseCidrDetailed } from '../ip'
import { normalizeNextHopType, type Route } from '../model/route'
import type { ParseResult, ParseWarning } from './types'

/**
 * Route tables from Azure Resource Graph, one row per route, as produced by
 * queries/route-tables.kql. Accepts `az graph query -o json` output
 * ({ data: [...] }) or a bare array of rows.
 */

export interface RouteTable {
  name: string
  resourceGroup: string
  subscriptionId: string
  disableBgpRoutePropagation: boolean
  routes: Route[]
}

interface ArgRouteRow {
  routeTable?: unknown
  resourceGroup?: unknown
  subscriptionId?: unknown
  disableBgp?: unknown
  routeName?: unknown
  prefix?: unknown
  nextHopType?: unknown
  nextHopIp?: unknown
}

// Numbers and booleans become text; anything else (null, objects) counts as missing, so the row gets a warning rather than "[object Object]".
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '')

function rowsOf(json: unknown): unknown[] | undefined {
  if (Array.isArray(json)) return json
  if (json && typeof json === 'object' && Array.isArray((json as { data?: unknown }).data)) {
    return (json as { data: unknown[] }).data
  }
  return undefined
}

/** Cheap check used by import detection. */
export function looksLikeArgRouteTables(json: unknown): boolean {
  const first = rowsOf(json)?.[0]
  return !!first && typeof first === 'object' && 'routeTable' in first && 'nextHopType' in first
}

/** Takes the JSON text, or the already-parsed value. */
export function parseArgRouteTables(input: unknown): ParseResult<RouteTable> {
  const warnings: ParseWarning[] = []
  let json: unknown = input
  if (typeof input === 'string') {
    try {
      json = JSON.parse(input.replace(/^﻿/, ''))
    } catch (e) {
      return { items: [], warnings: [{ message: `Not valid JSON: ${(e as Error).message}` }] }
    }
  }

  const rows = rowsOf(json)
  if (!rows) return { items: [], warnings: [{ message: 'Expected an array of rows or an object with a "data" array' }] }

  const tables = new Map<string, RouteTable>()
  rows.forEach((raw, i) => {
    const rowNo = i + 1
    if (!raw || typeof raw !== 'object') {
      warnings.push({ row: rowNo, message: 'Row is not an object; skipped' })
      return
    }
    const row = raw as ArgRouteRow
    const name = str(row.routeTable)
    const resourceGroup = str(row.resourceGroup)
    const subscriptionId = str(row.subscriptionId)
    const key = `${subscriptionId}/${resourceGroup}/${name}`.toLowerCase()

    let table = tables.get(key)
    if (!table) {
      table = {
        name,
        resourceGroup,
        subscriptionId,
        disableBgpRoutePropagation: row.disableBgp === true || str(row.disableBgp).toLowerCase() === 'true',
        routes: [],
      }
      tables.set(key, table)
    }

    const prefixText = str(row.prefix)
    // mv-expand leaves a row with an empty route for tables that have none.
    if (prefixText === '') return

    const nextHopRaw = str(row.nextHopType)
    const nextHopType = normalizeNextHopType(nextHopRaw)
    if (nextHopType === 'Unknown') warnings.push({ row: rowNo, message: `Unknown next hop type "${nextHopRaw}"` })

    try {
      const { cidr, hostBitsSet } = parseCidrDetailed(prefixText)
      if (hostBitsSet) warnings.push({ row: rowNo, message: `${prefixText} has host bits set` })
      const routeName = str(row.routeName)
      table.routes.push({
        prefix: cidr,
        prefixText,
        nextHopType,
        nextHopIp: str(row.nextHopIp) || undefined,
        source: 'User',
        state: 'Active',
        name: routeName || undefined,
        origin: `${name} / ${routeName}`,
      })
    } catch (e) {
      warnings.push({ row: rowNo, message: (e as Error).message })
    }
  })

  return { items: [...tables.values()], warnings }
}
