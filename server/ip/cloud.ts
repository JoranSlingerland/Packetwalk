import {
  AWS_URL,
  CLOUD_IDS,
  CLOUD_NAMES,
  findAzureDownload,
  fromAws,
  fromAzure,
  fromGoogle,
  GOOGLE_ALL_URL,
  GOOGLE_CLOUD_URL,
  type CloudId,
  type CloudRangeFile,
} from '../../src/core/cloud/feeds'
import { CloudRangeIndex } from '../../src/core/cloud/match'
import type { IpAddress } from '../../src/core/ip'
import type { CallRecord, CloudResult, CloudSource, ProviderStatus } from '../../src/core/online/api'
import { recordedFetch } from '../calls'

// The providers publish their ranges as public files: Azure weekly, AWS and
// Google whenever they change. The server downloads them on first use, keeps
// them in memory and checks addresses itself, so the address never goes to
// the providers. Only these plain downloads leave the server.

/** Microsoft's download page links the current weekly service-tags file. */
export const AZURE_PAGE = 'https://www.microsoft.com/en-us/download/details.aspx?id=56519'

const TIMEOUT_MS = 30_000
const MAX_BYTES = 32 * 1024 * 1024

/** Downloads one cloud's lists and converts them; every request lands in `calls`. */
export type FeedLoader = (cloud: CloudId, calls: CallRecord[]) => Promise<CloudRangeFile>

export const downloadFeed: FeedLoader = async (cloud, calls) => {
  const get = (url: string, text = false, sent = `Download ${url.split('/').pop()}`) =>
    recordedFetch(calls, 'cloud', url, sent, {}, TIMEOUT_MS, {
      maxBytes: MAX_BYTES,
      text,
    })
  const fetched = new Date().toISOString()
  switch (cloud) {
    case 'azure': {
      const url = findAzureDownload((await get(AZURE_PAGE, true, 'Open the service tags download page')) as string)
      if (!url) throw new Error('No service tags file linked on the Microsoft download page')
      return fromAzure((await get(url)) as Parameters<typeof fromAzure>[0], url, fetched)
    }
    case 'aws':
      return fromAws((await get(AWS_URL)) as Parameters<typeof fromAws>[0], fetched)
    case 'google': {
      const [cloudRanges, all] = await Promise.all([get(GOOGLE_CLOUD_URL), get(GOOGLE_ALL_URL)])
      return fromGoogle(cloudRanges as Parameters<typeof fromGoogle>[0], all as Parameters<typeof fromGoogle>[1], fetched)
    }
  }
}

interface Slot {
  index?: CloudRangeIndex
  loadedAt: number
  loading?: Promise<CloudRangeIndex>
  failedAt?: number
  error?: string
}

export interface CloudRangesOptions {
  load?: FeedLoader
  /** How long a downloaded list is used before it is fetched again. */
  ttlMs?: number
  /** After a failed download, how long to wait before trying again. */
  retryMs?: number
  now?: () => number
}

const age = (ms: number) =>
  ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`

/** The three clouds' range lists, downloaded on demand and shared by all lookups. */
export class CloudRanges {
  private slots = new Map<CloudId, Slot>()
  private load: FeedLoader
  private ttlMs: number
  private retryMs: number
  private now: () => number

  constructor(options: CloudRangesOptions = {}) {
    this.load = options.load ?? downloadFeed
    this.ttlMs = options.ttlMs ?? 6 * 3_600_000
    this.retryMs = options.retryMs ?? 5 * 60_000
    this.now = options.now ?? Date.now
  }

  /** A cloud's index: the cached copy while fresh, else a new download (falling back to the old copy if that fails). */
  async get(cloud: CloudId, calls: CallRecord[]): Promise<{ index: CloudRangeIndex; error?: string }> {
    const slot = this.slots.get(cloud) ?? { loadedAt: 0 }
    this.slots.set(cloud, slot)
    const now = this.now()
    const note = (detail: string, ok = true, cached = ok) =>
      calls.push({
        provider: 'cloud',
        host: 'local',
        hostName: 'Lookup server memory',
        protocol: 'local',
        sent: `${CLOUD_NAMES[cloud]} ranges`,
        ok,
        ms: 0,
        detail,
        cached,
      })

    if (slot.index && now - slot.loadedAt < this.ttlMs) {
      note(`Copy downloaded ${age(now - slot.loadedAt)} ago`)
      return { index: slot.index }
    }
    const recentlyFailed = slot.failedAt !== undefined && now - slot.failedAt < this.retryMs
    if (recentlyFailed && !slot.loading) {
      if (slot.index) {
        note(`Refresh failed ${age(now - slot.failedAt!)} ago; using the copy from ${age(now - slot.loadedAt)} ago`)
        return { index: slot.index, error: `Couldn't refresh: ${slot.error}` }
      }
      note(`Download failed ${age(now - slot.failedAt!)} ago: ${slot.error}`, false)
      throw new Error(`Couldn't download the ${CLOUD_NAMES[cloud]} ranges: ${slot.error}`)
    }

    if (slot.loading) {
      note('Waiting for a download another lookup started', true, false)
    } else {
      slot.loading = this.load(cloud, calls).then(
        (file) => {
          const index = new CloudRangeIndex(file)
          Object.assign(slot, {
            index,
            loadedAt: this.now(),
            loading: undefined,
            failedAt: undefined,
            error: undefined,
          })
          return index
        },
        (e: Error) => {
          Object.assign(slot, {
            loading: undefined,
            failedAt: this.now(),
            error: e.message,
          })
          throw e
        },
      )
    }
    try {
      return { index: await slot.loading }
    } catch (e) {
      if (slot.index)
        return {
          index: slot.index,
          error: `Couldn't refresh: ${(e as Error).message}`,
        }
      throw new Error(`Couldn't download the ${CLOUD_NAMES[cloud]} ranges: ${(e as Error).message}`, { cause: e })
    }
  }

  /** What the server holds right now, for the status endpoint. Downloads nothing. */
  status(): Pick<ProviderStatus, 'sources' | 'ttlHours'> {
    const sources = CLOUD_IDS.flatMap((cloud): NonNullable<ProviderStatus['sources']> => {
      const slot = this.slots.get(cloud)
      if (!slot?.index) return slot?.error ? [{ name: CLOUD_NAMES[cloud], error: slot.error }] : []
      const file = slot.index.file
      return file.feeds.map((f) => ({ name: f.title, version: f.version, published: f.published, fetched: file.fetched, error: slot.error }))
    })
    return { sources, ttlHours: this.ttlMs / 3_600_000 }
  }

  /** Checks the address against every cloud; one cloud failing doesn't stop the others. */
  async lookup(addr: IpAddress, calls: CallRecord[]): Promise<CloudResult> {
    const results = await Promise.all(
      CLOUD_IDS.map(async (cloud) => {
        try {
          const { index, error } = await this.get(cloud, calls)
          const source: CloudSource = {
            cloud,
            feeds: index.file.feeds,
            fetched: index.file.fetched,
            error,
          }
          return { source, matches: index.match(addr) }
        } catch (e) {
          return {
            source: { cloud, feeds: [], error: (e as Error).message },
            matches: [],
          }
        }
      }),
    )
    if (results.every((r) => r.source.error && r.source.feeds.length === 0)) throw new Error("Couldn't load any cloud range list")
    return {
      matches: results.flatMap((r) => r.matches).sort((a, b) => Number(b.prefix.split('/')[1]) - Number(a.prefix.split('/')[1])),
      sources: results.map((r) => r.source),
    }
  }
}
