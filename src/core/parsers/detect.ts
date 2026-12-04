import type { Route } from '../model/route'
import { looksLikeArgRouteTables, parseArgRouteTables } from './arg-route-tables'
import { looksLikeEffectiveRoutesCsv, parseEffectiveRoutesCsv } from './azure-effective-routes-csv'
import { parseSimpleRoutes } from './simple-routes'
import type { ParseWarning } from './types'

export type RouteFormat = 'azure-effective-routes' | 'arg-route-tables' | 'simple'

export const ROUTE_FORMAT_LABELS: Record<RouteFormat, string> = {
  'azure-effective-routes': 'Azure effective routes (portal CSV)',
  'arg-route-tables': 'Route tables (Resource Graph JSON)',
  simple: 'Route list (prefix and next hop per line)',
}

export interface RouteSet {
  /** A route table name, or the file's label for a single set. */
  name: string
  routes: Route[]
}

export interface ParsedRoutes {
  format: RouteFormat
  sets: RouteSet[]
  warnings: ParseWarning[]
}

export function detectRouteFormat(text: string): RouteFormat {
  const body = text.replace(/^﻿/, '').trimStart()
  if (body.startsWith('{') || body.startsWith('[')) {
    try {
      if (looksLikeArgRouteTables(JSON.parse(body))) return 'arg-route-tables'
    } catch {
      // not JSON after all
    }
  }
  const firstLine = body.split(/\r?\n/, 1)[0] ?? ''
  if (looksLikeEffectiveRoutesCsv(firstLine)) return 'azure-effective-routes'
  return 'simple'
}

/** Detect the format and parse into one or more named route sets. */
export function parseRoutes(text: string, label = 'pasted routes'): ParsedRoutes {
  const format = detectRouteFormat(text)
  if (format === 'arg-route-tables') {
    const { items, warnings } = parseArgRouteTables(text)
    return { format, sets: items.map((t) => ({ name: t.name, routes: t.routes })), warnings }
  }
  const { items, warnings } = format === 'azure-effective-routes' ? parseEffectiveRoutesCsv(text, label) : parseSimpleRoutes(text, label)
  return { format, sets: [{ name: label, routes: items }], warnings }
}
