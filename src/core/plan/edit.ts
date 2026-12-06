/**
 * Changes to the plan text. The text is the plan, so every edit (from the
 * editor or from the page's controls) is a change to its lines; comments,
 * spacing and the lines not touched stay as they are.
 */
import { compareCidr, formatCidr, type Cidr } from '../ip/cidr'
import { subtract } from '../ip/range'
import type { PlanLayout } from './layout'
import type { PlanLine, Token } from './parse'

const splitLines = (text: string) => text.split(/\r?\n/)

/** Replaces one token of a line with new text. */
function replaceToken(line: string, token: Token, value: string) {
  return line.slice(0, token.from) + value + line.slice(token.to)
}

/** The size, host count or address token of a subnet or network line. */
export function sizeToken(line: PlanLine): Token | undefined {
  return line.tokens.find((t) => t.kind === 'hosts' || t.kind === 'size' || (line.kind === 'subnet' && t.kind === 'address'))
}

/** Writes new text for some lines, by line number. */
export function setLines(text: string, changes: Map<number, string>): string {
  if (!changes.size) return text
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  return splitLines(text)
    .map((l, i) => changes.get(i) ?? l)
    .join(eol)
}

/** Replaces line `line` (0-based) with `value`; an empty array removes it, several lines insert. */
export function replaceLine(text: string, line: number, value: string[]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = splitLines(text)
  lines.splice(line, 1, ...value)
  return lines.join(eol)
}

/** Inserts lines after line `line` (0-based); -1 inserts at the top. */
export function insertAfter(text: string, line: number, value: string[]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = splitLines(text)
  lines.splice(line + 1, 0, ...value)
  return lines.join(eol)
}

/** Writes the address the planner chose into every line that has only a size or host count, so nothing moves later. */
export function pinAll(text: string, layout: PlanLayout): string {
  const changes = new Map<number, string>()
  const pin = (lineNo: number, cidr: Cidr | undefined) => {
    const line = layout.doc.lines[lineNo]
    const token = line && sizeToken(line)
    if (line && token && cidr) changes.set(lineNo, replaceToken(line.text, token, formatCidr(cidr)))
  }
  for (const n of layout.networks) {
    if (n.auto) pin(n.line, n.spaces[0])
    for (const s of n.subnets) if (s.auto) pin(s.line, s.cidr)
  }
  return setLines(text, changes)
}

/** True when some line still has only a size or host count. */
export function hasUnpinned(layout: PlanLayout): boolean {
  return layout.networks.some((n) => (n.auto && n.spaces.length > 0) || n.subnets.some((s) => s.auto && s.cidr))
}

/**
 * Places every subnet again, largest first, packed from the start of each
 * network, and writes the addresses. Subnets that don't fit keep their line.
 */
export function repack(text: string, layout: PlanLayout): string {
  const changes = new Map<number, string>()
  for (const n of layout.networks) {
    let free = [...n.spaces]
    const order = n.subnets.filter((s) => s.prefix !== undefined).sort((a, b) => a.prefix! - b.prefix! || a.line - b.line)
    for (const s of order) {
      const block = [...free].sort(compareCidr).find((c) => c.prefix <= s.prefix!)
      if (!block) continue
      const cidr: Cidr = { version: block.version, network: block.network, prefix: s.prefix! }
      free = subtract(free, [cidr])
      const line = layout.doc.lines[s.line]!
      const token = sizeToken(line)
      // A host count becomes the prefix it needed, so the line keeps its meaning as an address.
      if (token) changes.set(s.line, replaceToken(line.text, token, formatCidr(cidr)))
    }
  }
  return setLines(text, changes)
}
