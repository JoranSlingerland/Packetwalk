import { describe, expect, it } from 'vitest'
import { fromAws, type CloudId, type CloudRangeFile } from '../../../src/core/cloud/feeds'
import { parseIp } from '../../../src/core/ip'
import type { CallRecord } from '../../../src/core/online/api'
import { CloudRanges, type FeedLoader } from '../../../server/ip/cloud'

const file = (cloud: CloudId, prefix: string, name: string): CloudRangeFile => ({
  ...fromAws(
    {
      syncToken: '1',
      createDate: '2026-12-04-00-00-00',
      prefixes: [
        {
          ip_prefix: prefix,
          region: 'r',
          service: name,
          network_border_group: 'r',
        },
      ],
      ipv6_prefixes: [],
    },
    '2026-12-04T00:00:00Z',
  ),
  cloud,
})

const FILES: Record<CloudId, CloudRangeFile> = {
  azure: file('azure', '20.0.0.0/8', 'AzureCloud'),
  aws: file('aws', '3.0.0.0/8', 'EC2'),
  google: file('google', '34.0.0.0/8', 'Google Cloud'),
}

/** A loader that counts downloads and can be told to fail. */
function fakeLoader() {
  const state = { downloads: 0, failing: new Set<CloudId>() }
  const load: FeedLoader = async (cloud, calls) => {
    state.downloads++
    calls.push({
      provider: 'cloud',
      host: 'example.test',
      protocol: 'https',
      sent: `Download ${cloud}`,
      ok: !state.failing.has(cloud),
      ms: 1,
    })
    if (state.failing.has(cloud)) throw new Error('HTTP 503')
    return FILES[cloud]
  }
  return { state, load }
}

describe('CloudRanges', () => {
  it('downloads each cloud once, then answers from memory until the copy expires', async () => {
    let now = 0
    const { state, load } = fakeLoader()
    const ranges = new CloudRanges({ load, ttlMs: 1000, now: () => now })

    const first: CallRecord[] = []
    const r = await ranges.lookup(parseIp('3.1.2.3'), first)
    expect(r.matches).toEqual([
      {
        cloud: 'aws',
        prefix: '3.0.0.0/8',
        tags: [{ name: 'EC2', region: 'r' }],
      },
    ])
    expect(r.sources.map((s) => s.cloud)).toEqual(['azure', 'aws', 'google'])
    expect(state.downloads).toBe(3)
    expect(first.every((c) => c.protocol === 'https' && !c.cached)).toBe(true)
    expect(ranges.status()).toMatchObject({ ttlHours: 1000 / 3_600_000 })
    expect(ranges.status().sources?.length).toBeGreaterThanOrEqual(3)

    now = 500
    const second: CallRecord[] = []
    const again = await ranges.lookup(parseIp('3.1.2.3'), second)
    expect(state.downloads).toBe(3)
    expect(second.map((c) => c.protocol)).toEqual(['local', 'local', 'local'])
    expect(second.every((c) => c.cached)).toBe(true)
    expect(again.sources).toEqual(r.sources)

    now = 1500
    await ranges.lookup(parseIp('3.1.2.3'), [])
    expect(state.downloads).toBe(6)
  })

  it('shares one download between lookups that arrive together', async () => {
    const { state, load } = fakeLoader()
    const ranges = new CloudRanges({ load })
    await Promise.all([ranges.lookup(parseIp('20.1.1.1'), []), ranges.lookup(parseIp('20.1.1.1'), [])])
    expect(state.downloads).toBe(3)
  })

  it('keeps using the old copy when a refresh fails, and says so', async () => {
    let now = 0
    const { state, load } = fakeLoader()
    const ranges = new CloudRanges({
      load,
      ttlMs: 1000,
      retryMs: 10_000,
      now: () => now,
    })
    await ranges.lookup(parseIp('20.1.1.1'), [])

    now = 2000
    state.failing.add('azure')
    const r = await ranges.lookup(parseIp('20.1.1.1'), [])
    expect(r.matches[0]?.cloud).toBe('azure')
    expect(r.sources[0]!.error).toMatch(/Couldn't refresh: HTTP 503/)

    // Within the retry window it doesn't hammer the provider.
    const before = state.downloads
    now = 3000
    const calls: CallRecord[] = []
    await ranges.lookup(parseIp('20.1.1.1'), calls)
    expect(state.downloads).toBe(before + 2) // aws and google expired too; azure waits
    expect(calls.find((c) => c.sent === 'Azure ranges')?.detail).toMatch(/Refresh failed/)
  })

  it('reports a cloud that never loaded, and still checks the others', async () => {
    const { state, load } = fakeLoader()
    state.failing.add('google')
    const r = await new CloudRanges({ load }).lookup(parseIp('34.1.1.1'), [])
    expect(r.matches).toEqual([])
    expect(r.sources[2]).toMatchObject({
      cloud: 'google',
      feeds: [],
      error: "Couldn't download the Google ranges: HTTP 503",
    })
  })

  it('fails the lookup only when no cloud could be loaded', async () => {
    const { state, load } = fakeLoader()
    for (const c of ['azure', 'aws', 'google'] as CloudId[]) state.failing.add(c)
    await expect(new CloudRanges({ load }).lookup(parseIp('3.1.1.1'), [])).rejects.toThrow("Couldn't load any cloud range list")
  })
})
