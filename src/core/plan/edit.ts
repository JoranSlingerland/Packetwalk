/**
 * Changes to the plan text. The text is the plan, so every edit (from the
 * editor or from the page's controls) is a change to its lines; comments,
 * spacing and the lines not touched stay as they are.
 */
import { compareCidr, formatCidr, type Cidr } from '../ip/cidr'
import { subtract } from '../ip/range'
import type { PlanLayout } from './layout'
import type { PlanDoc, PlanLine, Token } from './parse'
import type { SubnetPurposeId } from '../azure/subnet-rules'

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

export interface SubnetPatch {
  name?: string
  /** New size text: hosts (120), a prefix (/26) or an address (10.0.1.0/26). */
  size?: string
  /** New purpose; workload or null removes it from the line. */
  purpose?: SubnetPurposeId | null
}

/** Changes the name, size or purpose of a subnet line in place, keeping everything else on it. */
export function editSubnet(text: string, doc: PlanDoc, lineNo: number, patch: SubnetPatch): string {
  const line = doc.lines[lineNo]
  if (!line || line.kind !== 'subnet') return text
  const size = sizeToken(line)
  const name = line.tokens.find((t) => t.kind === 'name')
  const purpose = line.tokens.find((t) => t.kind === 'purpose')
  const edits: { from: number; to: number; value: string }[] = []
  if (patch.name !== undefined) {
    const value = patch.name.trim().replace(/\s+/g, '-')
    if (name) edits.push({ from: name.from, to: name.to, value })
    else if (size && value) edits.push({ from: size.from, to: size.from, value: `${value} ` })
  }
  if (patch.size !== undefined && size) edits.push({ from: size.from, to: size.to, value: patch.size.trim() })
  if (patch.purpose !== undefined) {
    const value = patch.purpose === 'workload' ? null : patch.purpose
    if (purpose && value) edits.push({ from: purpose.from, to: purpose.to, value })
    else if (purpose) {
      // Take the space before it too.
      let from = purpose.from
      while (from > 0 && /\s/.test(line.text[from - 1]!)) from--
      edits.push({ from, to: purpose.to, value: '' })
    } else if (value && size) edits.push({ from: size.to, to: size.to, value: ` ${value}` })
  }
  let out = line.text
  for (const e of edits.sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.value + out.slice(e.to)
  return setLines(text, new Map([[lineNo, out]]))
}

/** The last line that belongs to a network: its own line, a subnet or a split. */
function lastLineOf(doc: PlanDoc, network: number): number {
  const spec = doc.networks[network]!
  const next = doc.networks[network + 1]?.line ?? doc.lines.length
  let last = spec.line
  for (const l of doc.lines) if (l.line > spec.line && l.line < next && (l.kind === 'subnet' || l.kind === 'split')) last = l.line
  return last
}

/** A name not used yet in the network: base, then base-2, base-3 ... */
export function freeName(layout: PlanLayout, network: number, base: string): string {
  const taken = new Set(layout.networks[network]?.subnets.map((s) => s.name.toLowerCase()) ?? [])
  let name = base
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}`
  return name
}

/**
 * Adds a subnet to a network, pinned at the place the planner picks for it,
 * as the VNet planner did. Returns the new text and the new line.
 */
export function addSubnet(
  text: string,
  layout: PlanLayout,
  network: number,
  subnet: { name: string; prefix: number; purpose?: SubnetPurposeId },
  relayout: (text: string) => PlanLayout,
): { text: string; line: number } {
  const doc = layout.doc
  const after = lastLineOf(doc, network)
  const sample = doc.lines.find((l) => l.line > doc.networks[network]!.line && l.line <= after && l.kind === 'subnet')
  const indent = sample ? /^\s*/.exec(sample.text)![0] : '  '
  const purpose = subnet.purpose && subnet.purpose !== 'workload' ? ` ${subnet.purpose}` : ''
  const draft = insertAfter(text, after, [`${indent}${subnet.name} /${subnet.prefix}${purpose}`])
  const line = after + 1
  const placed = relayout(draft)
    .networks.flatMap((n) => n.subnets)
    .find((s) => s.line === line)
  const final = placed?.cidr ? replaceLine(draft, line, [`${indent}${subnet.name} ${formatCidr(placed.cidr)}${purpose}`]) : draft
  return { text: final, line }
}

/** A network name not used yet: base-1, base-2 ... (or base itself for a hub). */
export function freeNetworkName(layout: PlanLayout, base: string, numbered = true): string {
  const taken = new Set(layout.networks.map((n) => n.name.toLowerCase()))
  if (!numbered && !taken.has(base.toLowerCase())) return base
  for (let n = 1; ; n++) if (!taken.has(`${base}-${n}`.toLowerCase())) return `${base}-${n}`
}

const PRIVATE_POOL: Cidr = { version: 4, network: 0x0a000000n, prefix: 8 } // 10.0.0.0/8

/**
 * Adds a network at the end of the plan, pinned where it lands: in the
 * supernet when there is one, else in the first free block of 10.0.0.0/8.
 * A generic plain network is written as a bare prefix; the rest as
 * "hub|spoke|vnet name address".
 */
export function addNetwork(
  text: string,
  layout: PlanLayout,
  network: { role: 'hub' | 'spoke' | 'vnet' | 'network'; name: string; prefix: number },
): { text: string; line: number } {
  const taken = [...layout.avoid, ...layout.networks.flatMap((n) => n.spaces)]
  const pool = layout.supernet ? [layout.supernet] : [PRIVATE_POOL]
  const block = subtract(pool, taken)
    .sort(compareCidr)
    .find((c) => c.prefix <= network.prefix)
  const where = block ? formatCidr({ version: block.version, network: block.network, prefix: network.prefix }) : `/${network.prefix}`
  const line = network.role === 'network' ? where : `${network.role} ${network.name} ${where}`
  const lines = text.replace(/\s+$/, '').split(/\r?\n/)
  const out = text.trim() ? [...lines, '', line, ''] : [line, '']
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  return { text: out.join(eol), line: out.length - 2 }
}

/** Removes a network with its subnets and split line. */
export function removeNetwork(text: string, doc: PlanDoc, network: number): string {
  const from = doc.networks[network]?.line
  if (from === undefined) return text
  const to = lastLineOf(doc, network)
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = splitLines(text)
  lines.splice(from, to - from + 1)
  // Don't leave two blank lines where the network was.
  if (from > 0 && from < lines.length && !lines[from - 1]!.trim() && !lines[from]!.trim()) lines.splice(from, 1)
  return lines.join(eol)
}

/** How a split divides a network: a count ("4") or a prefix ("/26"). */
export type SplitBy = { kind: 'count'; count: number } | { kind: 'prefix'; prefix: number }

/**
 * Splits a network into equal subnets, changes how it is split, or (with
 * null) takes the split away. The split line goes right after the network
 * line, indented like a subnet; an existing one is rewritten in place.
 */
export function setSplit(text: string, doc: PlanDoc, network: number, by: SplitBy | null): string {
  const spec = doc.networks[network]
  if (!spec) return text
  const line = by && `split into ${by.kind === 'count' ? by.count : `/${by.prefix}`}`
  if (spec.split) {
    if (!line) return replaceLine(text, spec.split.line, [])
    const old = doc.lines[spec.split.line]!.text
    const indent = /^\s*/.exec(old)![0]
    const comment = /\s+#.*$/.exec(old)?.[0] ?? ''
    return replaceLine(text, spec.split.line, [`${indent}${line}${comment}`])
  }
  return line ? insertAfter(text, spec.line, [`  ${line}`]) : text
}
