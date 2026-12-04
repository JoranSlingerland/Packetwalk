// Turns the cloud providers' public IP range feeds into one compact format.
// No imports: scripts/fetch-ranges.mjs runs this file directly with Node when
// the image is built, and the browser loads the result from /ranges/.

export type CloudId = 'azure' | 'aws' | 'google'

export const CLOUD_IDS: CloudId[] = ['azure', 'aws', 'google']

export const CLOUD_NAMES: Record<CloudId, string> = {
  azure: 'Azure',
  aws: 'AWS',
  google: 'Google',
}

/** One label a prefix can carry: an Azure service tag, an AWS service in a region, a Google Cloud region. */
export interface RangeTag {
  name: string
  service?: string
  region?: string
  /** Extra context, e.g. an AWS network border group that differs from the region. */
  note?: string
}

export interface RangeFeed {
  /** What the file is, e.g. "Azure service tags". */
  title: string
  /** Where the data came from. */
  url: string
  /** The provider's own version marker (change number, sync token). */
  version: string
  /** When the provider published this data, ISO 8601. */
  published: string
}

export interface CloudRangeFile {
  cloud: CloudId
  feeds: RangeFeed[]
  /** When Packetwalk downloaded the feeds, ISO 8601. */
  fetched: string
  tags: RangeTag[]
  /** Each prefix once, with the indexes into `tags` it belongs to. */
  prefixes: [cidr: string, tags: number[]][]
}

/** Collects tags and prefixes, giving each tag one index and each prefix one entry. */
class Builder {
  tags: RangeTag[] = []
  private tagIndex = new Map<string, number>()
  private prefixTags = new Map<string, Set<number>>()

  tag(t: RangeTag): number {
    const key = JSON.stringify([t.name, t.service ?? '', t.region ?? '', t.note ?? ''])
    let i = this.tagIndex.get(key)
    if (i === undefined) {
      i = this.tags.length
      this.tags.push(Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined && v !== '')) as unknown as RangeTag)
      this.tagIndex.set(key, i)
    }
    return i
  }

  add(cidr: string, tag: number) {
    const key = cidr.trim().toLowerCase()
    if (!key) return
    let set = this.prefixTags.get(key)
    if (!set) this.prefixTags.set(key, (set = new Set()))
    set.add(tag)
  }

  file(cloud: CloudId, feeds: RangeFeed[], fetched: string): CloudRangeFile {
    const prefixes = [...this.prefixTags].map(([cidr, set]) => [cidr, [...set].sort((a, b) => a - b)] as [string, number[]])
    return { cloud, feeds, fetched, tags: this.tags, prefixes }
  }
}

function need<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`Feed is missing ${what}`)
  return value
}

// ---- Azure: ServiceTags_Public_YYYYMMDD.json ----

interface AzureServiceTags {
  changeNumber: number
  cloud: string
  values: {
    name: string
    properties: {
      region?: string
      systemService?: string
      addressPrefixes: string[]
    }
  }[]
}

/** The download page links a new file each week; its name carries the date. */
export function findAzureDownload(html: string): string | undefined {
  const links = html.match(/https:\/\/download\.microsoft\.com\/download\/[^"'\s<>]*ServiceTags_Public_\d{8}\.json/g) ?? []
  return [...new Set(links)].sort((a, b) => azureFileDate(b).localeCompare(azureFileDate(a)))[0]
}

const azureFileDate = (url: string) => /ServiceTags_Public_(\d{8})\.json/.exec(url)?.[1] ?? ''

export function fromAzure(raw: AzureServiceTags, url: string, fetched: string): CloudRangeFile {
  const b = new Builder()
  for (const v of need(raw.values, 'values')) {
    const i = b.tag({
      name: v.name,
      service: v.properties.systemService,
      region: v.properties.region,
    })
    for (const p of v.properties.addressPrefixes ?? []) b.add(p, i)
  }
  const d = azureFileDate(url)
  const published = d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : fetched.slice(0, 10)
  return b.file(
    'azure',
    [
      {
        title: `Azure service tags (${raw.cloud})`,
        url,
        version: `change ${raw.changeNumber}`,
        published,
      },
    ],
    fetched,
  )
}

// ---- AWS: ip-ranges.json ----

interface AwsRanges {
  syncToken: string
  createDate: string
  prefixes: {
    ip_prefix: string
    region: string
    service: string
    network_border_group: string
  }[]
  ipv6_prefixes: {
    ipv6_prefix: string
    region: string
    service: string
    network_border_group: string
  }[]
}

export const AWS_URL = 'https://ip-ranges.amazonaws.com/ip-ranges.json'

export function fromAws(raw: AwsRanges, fetched: string): CloudRangeFile {
  const b = new Builder()
  const add = (cidr: string, p: { region: string; service: string; network_border_group: string }) =>
    b.add(
      cidr,
      b.tag({
        name: p.service,
        region: p.region,
        note: p.network_border_group && p.network_border_group !== p.region ? `border group ${p.network_border_group}` : undefined,
      }),
    )
  for (const p of need(raw.prefixes, 'prefixes')) add(p.ip_prefix, p)
  for (const p of need(raw.ipv6_prefixes, 'ipv6_prefixes')) add(p.ipv6_prefix, p)
  // createDate is "YYYY-MM-DD-hh-mm-ss" in UTC.
  const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-(\d{2})$/.exec(raw.createDate)
  const published = m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}Z` : raw.createDate
  return b.file(
    'aws',
    [
      {
        title: 'AWS IP address ranges',
        url: AWS_URL,
        version: `sync ${raw.syncToken}`,
        published,
      },
    ],
    fetched,
  )
}

// ---- Google: cloud.json (Google Cloud) and goog.json (all of Google) ----

interface GoogleRanges {
  syncToken: string
  creationTime: string
  prefixes: {
    ipv4Prefix?: string
    ipv6Prefix?: string
    service?: string
    scope?: string
  }[]
}

export const GOOGLE_CLOUD_URL = 'https://www.gstatic.com/ipranges/cloud.json'
export const GOOGLE_ALL_URL = 'https://www.gstatic.com/ipranges/goog.json'

const googleTime = (t: string) => (/[zZ]|[+-]\d\d:\d\d$/.test(t) ? t : `${t}Z`)

export function fromGoogle(cloud: GoogleRanges, all: GoogleRanges, fetched: string): CloudRangeFile {
  const b = new Builder()
  for (const p of need(cloud.prefixes, 'prefixes')) {
    const i = b.tag({
      name: p.service ?? 'Google Cloud',
      service: p.service ?? 'Google Cloud',
      region: p.scope,
    })
    for (const c of [p.ipv4Prefix, p.ipv6Prefix]) if (c) b.add(c, i)
  }
  // goog.json covers everything Google announces, customer cloud ranges included;
  // an address only here is a Google service such as Search, Gmail or 8.8.8.8.
  const g = b.tag({
    name: 'Google',
    service: 'Google services',
    note: 'all Google ranges (goog.json), Google Cloud included',
  })
  for (const p of need(all.prefixes, 'prefixes')) for (const c of [p.ipv4Prefix, p.ipv6Prefix]) if (c) b.add(c, g)
  return b.file(
    'google',
    [
      {
        title: 'Google Cloud IP ranges',
        url: GOOGLE_CLOUD_URL,
        version: `sync ${cloud.syncToken}`,
        published: googleTime(cloud.creationTime),
      },
      {
        title: 'All Google IP ranges',
        url: GOOGLE_ALL_URL,
        version: `sync ${all.syncToken}`,
        published: googleTime(all.creationTime),
      },
    ],
    fetched,
  )
}
