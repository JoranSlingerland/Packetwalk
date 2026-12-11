import type { CallRecord, ReleaseResponse } from '../src/core/online/api'
import { recordedFetch } from './calls'

/** Where Packetwalk's releases are published. */
export const RELEASES_API = 'https://api.github.com/repos/JoranSlingerland/Packetwalk/releases/latest'

export interface LatestRelease {
  /** "1.6.2", without the v. */
  version: string
  url: string
  publishedAt?: string
}

/** The fields we use from GitHub's release object, or undefined when it isn't a plain x.y.z release. */
export function parseRelease(value: unknown): LatestRelease | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { tag_name, html_url, published_at, draft, prerelease } = value as Record<string, unknown>
  if (draft === true || prerelease === true) return undefined
  if (typeof tag_name !== 'string') return undefined
  const m = /^v?(\d+\.\d+\.\d+)$/.exec(tag_name)
  if (!m?.[1]) return undefined
  const url = typeof html_url === 'string' && html_url.startsWith('https://github.com/') ? html_url : undefined
  if (!url) return undefined
  return { version: m[1], url, ...(typeof published_at === 'string' ? { publishedAt: published_at } : {}) }
}

type Loader = (calls: CallRecord[]) => Promise<LatestRelease>

async function download(calls: CallRecord[]): Promise<LatestRelease> {
  const body = await recordedFetch(calls, 'releases', RELEASES_API, 'A request for the latest Packetwalk release', {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  })
  const release = parseRelease(body)
  if (!release) throw new Error('GitHub sent no usable release')
  return release
}

export interface ReleaseCheckOptions {
  load?: Loader
  /** How long an answer is kept. GitHub allows 60 unauthenticated requests an hour per address. */
  ttlMs?: number
  /** How long a failure is kept before asking again. */
  retryMs?: number
  now?: () => number
}

/** The latest release on GitHub, asked at most every few hours however many pages ask the server. */
export class ReleaseCheck {
  private load: Loader
  private ttlMs: number
  private retryMs: number
  private now: () => number
  private latest?: LatestRelease
  private error?: string
  private checkedAt = 0
  private pending?: Promise<void>

  constructor(options: ReleaseCheckOptions = {}) {
    this.load = options.load ?? download
    this.ttlMs = options.ttlMs ?? 6 * 3_600_000
    this.retryMs = options.retryMs ?? 30 * 60_000
    this.now = options.now ?? Date.now
  }

  /** The cached answer while fresh, else a new request; a failure keeps the last good answer. */
  async get(calls: CallRecord[]): Promise<ReleaseResponse> {
    const age = this.now() - this.checkedAt
    const fresh = this.checkedAt > 0 && age < (this.error ? this.retryMs : this.ttlMs)
    if (!fresh) {
      // Requests that arrive while one is out share it.
      this.pending ??= this.refresh(calls)
      await this.pending
    } else {
      calls.push({
        provider: 'releases',
        host: 'local',
        hostName: 'Lookup server memory',
        protocol: 'local',
        sent: 'Latest Packetwalk release',
        ok: !this.error,
        ms: 0,
        cached: true,
        detail: this.error ?? `Asked GitHub ${Math.round(age / 60_000)} min ago`,
      })
    }
    return {
      ...this.latest,
      calls,
      ...(this.error ? { error: this.error } : {}),
    }
  }

  private async refresh(calls: CallRecord[]) {
    try {
      this.latest = await this.load(calls)
      this.error = undefined
    } catch (e) {
      this.error = (e as Error).message
    } finally {
      this.checkedAt = this.now()
      this.pending = undefined
    }
  }

  /** The last answer, for the server status. */
  status(): { version?: string; error?: string } {
    return { ...(this.latest ? { version: `v${this.latest.version}` } : {}), ...(this.error ? { error: this.error } : {}) }
  }
}
