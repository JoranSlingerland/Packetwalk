/**
 * Azure service tags: which tags hold an address or a prefix, and which
 * prefixes a tag holds. Reads the compact range file the cloud lookups use
 * (src/core/cloud/feeds.ts), from the lookup server or from Microsoft's
 * ServiceTags_Public_*.json loaded by hand.
 */
import { fromAzure, type CloudRangeFile } from '../cloud/feeds'
import { compareCidr, containsCidr, containsIp, formatCidr, overlaps, tryParseCidr, tryParseIp, type Cidr } from '../ip'

export interface ServiceTag {
  name: string
  /** The service behind it, e.g. AzureStorage; absent on tags that span services. */
  service?: string
  /** The region of a regional tag, e.g. westeurope; absent on global tags. */
  region?: string
  prefixes: Cidr[]
}

export interface ServiceTagData {
  file: CloudRangeFile
  tags: ServiceTag[]
  /** Prefixes in the file that didn't parse. */
  skipped: string[]
}

/** Builds the tag list, each tag with its prefixes sorted (IPv4 first). */
export function serviceTagData(file: CloudRangeFile): ServiceTagData {
  const prefixes: Cidr[][] = file.tags.map(() => [])
  const skipped: string[] = []
  for (const [text, tags] of file.prefixes) {
    const c = tryParseCidr(text)
    if (!c) {
      skipped.push(text)
      continue
    }
    for (const i of tags) prefixes[i]?.push(c)
  }
  const tags = file.tags.map((t, i) => ({ name: t.name, service: t.service, region: t.region, prefixes: prefixes[i]!.sort(compareCidr) }))
  return { file, tags: tags.sort((a, b) => a.name.localeCompare(b.name)), skipped }
}

/** Reads Microsoft's service tags file. The file name carries its publish date. */
export function readServiceTagsFile(name: string, text: string, now = new Date()): CloudRangeFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error(`${name} is not JSON.`)
  }
  const r = raw as { values?: unknown; changeNumber?: unknown; cloud?: unknown }
  if (!Array.isArray(r.values) || typeof r.cloud !== 'string')
    throw new Error(`${name} is not a service tags file: it has no "values" list and "cloud". Download ServiceTags_Public_<date>.json from Microsoft.`)
  return fromAzure(raw as Parameters<typeof fromAzure>[0], name, now.toISOString())
}

export interface TagHit {
  tag: ServiceTag
  /** The tag's prefixes that hold the address, or that overlap the prefix asked about. */
  matched: Cidr[]
  /** For a prefix asked about: whether one tag prefix holds all of it. */
  whole: boolean
}

export type TagQuery =
  | { kind: 'empty' }
  | { kind: 'address'; text: string; hits: TagHit[] }
  | { kind: 'prefix'; cidr: Cidr; hits: TagHit[] }
  | { kind: 'name'; text: string; tags: ServiceTag[] }

/** The most specific match first, then regional before global, then by name. */
function sortHits(hits: TagHit[]) {
  const best = (h: TagHit) => Math.max(...h.matched.map((c) => c.prefix))
  return hits.sort((a, b) => best(b) - best(a) || Number(!a.tag.region) - Number(!b.tag.region) || a.tag.name.localeCompare(b.tag.name))
}

/** An address, a prefix or (anything else) part of a tag name, service or region. */
export function queryTags(data: ServiceTagData, input: string): TagQuery {
  const text = input.trim()
  if (!text) return { kind: 'empty' }
  const ip = tryParseIp(text)
  if (ip) {
    const hits = data.tags.flatMap((tag) => {
      const matched = tag.prefixes.filter((p) => containsIp(p, ip))
      return matched.length ? [{ tag, matched, whole: true }] : []
    })
    return { kind: 'address', text, hits: sortHits(hits) }
  }
  const cidr = text.includes('/') ? tryParseCidr(text) : undefined
  if (cidr) {
    const hits = data.tags.flatMap((tag) => {
      const matched = tag.prefixes.filter((p) => p.version === cidr.version && overlaps(p, cidr))
      return matched.length ? [{ tag, matched, whole: matched.some((p) => containsCidr(p, cidr)) }] : []
    })
    return { kind: 'prefix', cidr, hits: sortHits(hits) }
  }
  const needle = text.toLowerCase()
  const exact = data.tags.find((t) => t.name.toLowerCase() === needle)
  const tags = data.tags.filter((t) => t !== exact && [t.name, t.service ?? '', t.region ?? ''].some((s) => s.toLowerCase().includes(needle)))
  return { kind: 'name', text, tags: exact ? [exact, ...tags] : tags }
}

export function findTag(data: ServiceTagData, name: string): ServiceTag | undefined {
  return data.tags.find((t) => t.name.toLowerCase() === name.toLowerCase())
}

/** A tag's prefixes as text, one per line, for copying into an NSG, firewall or allow list. */
export function prefixList(tag: ServiceTag, version?: 4 | 6): string {
  return tag.prefixes
    .filter((p) => !version || p.version === version)
    .map(formatCidr)
    .join('\n')
}

export interface TagChange {
  name: string
  /** Prefixes the newer edition lists and the older doesn't, and the other way round. */
  added: Cidr[]
  removed: Cidr[]
}

export interface EditionComparison {
  /** Tags only in the newer edition, and only in the older one. */
  newTags: ServiceTag[]
  goneTags: ServiceTag[]
  /** Tags in both whose prefixes changed, most changes first. */
  changed: TagChange[]
  /** How many tags are in both and unchanged. */
  unchanged: number
}

/** What changed between two editions of the service tags list, tag by tag, by prefix as written. */
export function compareEditions(older: ServiceTagData, newer: ServiceTagData): EditionComparison {
  const key = (t: ServiceTag) => t.name.toLowerCase()
  const before = new Map(older.tags.map((t) => [key(t), t]))
  const after = new Map(newer.tags.map((t) => [key(t), t]))
  const changed: TagChange[] = []
  let unchanged = 0
  for (const [k, now] of after) {
    const was = before.get(k)
    if (!was) continue
    const had = new Set(was.prefixes.map(formatCidr))
    const has = new Set(now.prefixes.map(formatCidr))
    const added = now.prefixes.filter((p) => !had.has(formatCidr(p)))
    const removed = was.prefixes.filter((p) => !has.has(formatCidr(p)))
    if (added.length || removed.length) changed.push({ name: now.name, added, removed })
    else unchanged++
  }
  return {
    newTags: newer.tags.filter((t) => !before.has(key(t))),
    goneTags: older.tags.filter((t) => !after.has(key(t))),
    changed: changed.sort((a, b) => b.added.length + b.removed.length - (a.added.length + a.removed.length) || a.name.localeCompare(b.name)),
    unchanged,
  }
}
