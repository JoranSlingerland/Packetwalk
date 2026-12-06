/**
 * The network planner's plan text: one line per thing, read top to bottom.
 *
 *   supernet 10.20.0.0/16              the range the networks are carved from (optional)
 *   avoid 10.0.0.0/16 192.168.0.0/16   ranges used elsewhere; nothing is placed on them
 *
 *   hub vnet-hub-weu /22               a network: hub, spoke or vnet, a name, and either
 *   spoke vnet-spoke-prod 10.20.8.0/21   addresses or a size taken from the supernet
 *   10.30.0.0/24                       a line starting with a prefix is a network too
 *
 *     GatewaySubnet /27                a subnet: a name and a size (/27),
 *     web 120                            a host count (120),
 *     data 10.20.20.0/24                 or an address, which pins it there
 *     snet-dns-in /28 dns-inbound        an optional purpose for the Azure checks
 *     split into 4                       a network split into equal subnets (or "split into /26")
 *
 * Indenting is up to you. # starts a comment. Nothing here throws: a line that
 * can't be read keeps its message and the rest of the plan still works.
 */
import { formatCidr, parseCidrDetailed, type Cidr } from '../ip/cidr'
import { SUBNET_PURPOSES, type SubnetPurposeId } from '../azure/subnet-rules'

export type TokenKind = 'keyword' | 'name' | 'address' | 'size' | 'hosts' | 'purpose' | 'comment' | 'invalid'

/** A piece of a line, by character offset in that line, for highlighting. */
export interface Token {
  kind: TokenKind
  from: number
  to: number
}

export type LineKind = 'blank' | 'comment' | 'supernet' | 'avoid' | 'network' | 'subnet' | 'split'

export interface PlanLine {
  /** 0-based line number. */
  line: number
  text: string
  kind: LineKind
  tokens: Token[]
  /** Why the line can't be used as written. */
  error?: string
}

export type NetworkRole = 'hub' | 'spoke' | 'vnet' | 'network'

export type SubnetSize = { kind: 'hosts'; hosts: bigint } | { kind: 'prefix'; prefix: number } | { kind: 'address'; cidr: Cidr }

export interface SubnetSpec {
  line: number
  name?: string
  size: SubnetSize
  purpose?: SubnetPurposeId
}

export interface SplitSpec {
  line: number
  by: { kind: 'count'; count: number } | { kind: 'prefix'; prefix: number }
}

export interface NetworkSpec {
  line: number
  role: NetworkRole
  name?: string
  /** Addresses given on the line. */
  spaces: Cidr[]
  /** A size to take from the supernet, when no addresses are given. */
  size?: number
  subnets: SubnetSpec[]
  split?: SplitSpec
}

export interface PlanDoc {
  lines: PlanLine[]
  supernet?: { line: number; cidr: Cidr }
  avoid: { line: number; cidr: Cidr }[]
  networks: NetworkSpec[]
}

const PURPOSE_IDS = new Set<string>(SUBNET_PURPOSES.map((p) => p.id))
const NETWORK_KEYWORDS = new Set(['hub', 'spoke', 'vnet'])

interface Word {
  text: string
  from: number
  to: number
}

/** Words split on spaces and commas, with their offsets; the comment, if any. */
function words(text: string): { words: Word[]; comment?: Token } {
  const hash = text.indexOf('#')
  const body = hash === -1 ? text : text.slice(0, hash)
  const out: Word[] = []
  for (const m of body.matchAll(/[^\s,]+/g)) out.push({ text: m[0], from: m.index, to: m.index + m[0].length })
  return { words: out, comment: hash === -1 ? undefined : { kind: 'comment', from: hash, to: text.length } }
}

type Cell = { ok: true; cidr: Cidr } | { ok: false; error: string }

const looksLikeAddress = (w: string) => /^[0-9a-f:.]+\/\d+$/i.test(w) && (w.includes('.') || w.includes(':'))
const sizeOf = (w: string) => (/^\/\d{1,3}$/.test(w) ? Number(w.slice(1)) : undefined)
const hostsOf = (w: string) => (/^\d+$/.test(w) ? BigInt(w) : undefined)

function readAddress(w: string): Cell {
  try {
    const d = parseCidrDetailed(w)
    if (d.hostBitsSet) return { ok: false, error: `${w} has host bits set; did you mean ${formatCidr(d.cidr)}?` }
    return { ok: true, cidr: d.cidr }
  } catch {
    return { ok: false, error: `"${w}" is not a prefix like 10.0.0.0/24` }
  }
}

function checkSize(prefix: number): string | undefined {
  return prefix > 128 ? `/${prefix} is not a prefix length` : undefined
}

/** Reads a plan. Never throws: problems stay on their lines. */
export function parsePlan(text: string): PlanDoc {
  const doc: PlanDoc = { lines: [], avoid: [], networks: [] }
  let current: NetworkSpec | undefined

  text.split(/\r?\n/).forEach((raw, line) => {
    const { words: ws, comment } = words(raw)
    const out: PlanLine = { line, text: raw, kind: ws.length ? 'subnet' : comment ? 'comment' : 'blank', tokens: comment ? [comment] : [] }
    doc.lines.push(out)
    if (!ws.length) return

    const token = (w: Word, kind: TokenKind) => out.tokens.push({ kind, from: w.from, to: w.to })
    const fail = (w: Word | undefined, error: string) => {
      if (w) token(w, 'invalid')
      out.error ??= error
    }
    const first = ws[0]!
    const keyword = first.text.toLowerCase()
    const indented = /^\s/.test(raw)

    // supernet <prefix>
    if (keyword === 'supernet') {
      out.kind = 'supernet'
      token(first, 'keyword')
      const [w, ...rest] = ws.slice(1)
      if (!w) return fail(undefined, 'Add the supernet, e.g. supernet 10.20.0.0/16')
      const a = readAddress(w.text)
      if (!a.ok) return fail(w, a.error)
      token(w, 'address')
      rest.forEach((x) => fail(x, 'A plan has one supernet; put other ranges on their own network lines'))
      if (doc.supernet) return fail(undefined, `There is already a supernet on line ${doc.supernet.line + 1}`)
      if (!out.error) doc.supernet = { line, cidr: a.cidr }
      return
    }

    // avoid <prefix> [<prefix> ...]
    if (keyword === 'avoid') {
      out.kind = 'avoid'
      token(first, 'keyword')
      if (ws.length === 1) return fail(undefined, 'Add the ranges to keep free, e.g. avoid 10.0.0.0/16 192.168.0.0/16')
      for (const w of ws.slice(1)) {
        const a = readAddress(w.text)
        if (!a.ok) fail(w, a.error)
        else {
          token(w, 'address')
          doc.avoid.push({ line, cidr: a.cidr })
        }
      }
      return
    }

    // hub|spoke|vnet [name] [<prefix> ... | /size], or an unindented line that starts with a prefix
    if (NETWORK_KEYWORDS.has(keyword) || (!indented && looksLikeAddress(first.text))) {
      out.kind = 'network'
      const named = NETWORK_KEYWORDS.has(keyword)
      const net: NetworkSpec = { line, role: named ? (keyword as NetworkRole) : 'network', spaces: [], subnets: [] }
      let rest = ws
      if (named) {
        token(first, 'keyword')
        rest = ws.slice(1)
        const name = rest[0]
        if (name && !looksLikeAddress(name.text) && sizeOf(name.text) === undefined) {
          net.name = name.text
          token(name, 'name')
          rest = rest.slice(1)
        }
      }
      for (const w of rest) {
        const size = sizeOf(w.text)
        if (size !== undefined) {
          const bad = checkSize(size)
          if (bad) fail(w, bad)
          else if (net.size !== undefined || net.spaces.length) fail(w, 'Give a network either addresses or one size, not both')
          else {
            net.size = size
            token(w, 'size')
          }
          continue
        }
        if (!looksLikeAddress(w.text)) {
          fail(w, `"${w.text}" is not an address or a size; a network line is: ${named ? keyword : 'vnet'} name 10.0.0.0/16`)
          continue
        }
        const a = readAddress(w.text)
        if (!a.ok) fail(w, a.error)
        else if (net.size !== undefined) fail(w, 'Give a network either addresses or one size, not both')
        else {
          net.spaces.push(a.cidr)
          token(w, 'address')
        }
      }
      doc.networks.push(net)
      current = net
      return
    }

    // split into N | split into /P
    if (keyword === 'split' && ws[1]?.text.toLowerCase() === 'into') {
      out.kind = 'split'
      token(first, 'keyword')
      token(ws[1], 'keyword')
      const w = ws[2]
      if (!current) return fail(w, 'Start with a network to split, e.g. 10.0.0.0/24')
      if (!w) return fail(undefined, 'Say how: split into 4, or split into /26')
      const size = sizeOf(w.text)
      const count = hostsOf(w.text)
      if (size !== undefined && !checkSize(size)) {
        token(w, 'size')
        current.split ??= { line, by: { kind: 'prefix', prefix: size } }
      } else if (count !== undefined && count >= 1n && count <= 1_000_000n) {
        token(w, 'hosts')
        current.split ??= { line, by: { kind: 'count', count: Number(count) } }
      } else return fail(w, 'Say how: split into 4, or split into /26')
      ws.slice(3).forEach((x) => fail(x, 'Nothing more goes after split into'))
      if (current.split.line !== line) fail(undefined, `This network is already split on line ${current.split.line + 1}`)
      return
    }

    // [name] <hosts | /size | address> [purpose]
    let rest = ws
    let name: string | undefined
    const isSize = (w: string) => hostsOf(w) !== undefined || sizeOf(w) !== undefined || looksLikeAddress(w)
    if (!isSize(first.text)) {
      name = first.text
      token(first, 'name')
      rest = ws.slice(1)
    }
    const w = rest[0]
    if (!w || !isSize(w.text)) {
      return fail(w, `Add a size after ${name ?? 'the name'}: hosts (120), a prefix (/26) or an address (10.0.1.0/26)`)
    }
    let size: SubnetSize | undefined
    const hosts = hostsOf(w.text)
    const prefix = sizeOf(w.text)
    if (hosts !== undefined) {
      if (hosts < 1n) fail(w, 'A subnet needs at least 1 host')
      else size = { kind: 'hosts', hosts }
      token(w, 'hosts')
    } else if (prefix !== undefined) {
      const bad = checkSize(prefix)
      if (bad) fail(w, bad)
      else {
        size = { kind: 'prefix', prefix }
        token(w, 'size')
      }
    } else {
      const a = readAddress(w.text)
      if (!a.ok) fail(w, a.error)
      else {
        size = { kind: 'address', cidr: a.cidr }
        token(w, 'address')
      }
    }
    let purpose: SubnetPurposeId | undefined
    for (const x of rest.slice(1)) {
      if (!purpose && PURPOSE_IDS.has(x.text.toLowerCase())) {
        purpose = x.text.toLowerCase() as SubnetPurposeId
        token(x, 'purpose')
      } else fail(x, `"${x.text}" is not a purpose; use one of ${[...PURPOSE_IDS].join(', ')}`)
    }
    if (!current) return fail(undefined, 'Start with a network for this subnet, e.g. 10.0.0.0/24 or vnet my-vnet 10.0.0.0/16')
    if (size && !out.error) current.subnets.push({ line, name, size, purpose })
  })

  for (const l of doc.lines) l.tokens.sort((a, b) => a.from - b.from)
  return doc
}
