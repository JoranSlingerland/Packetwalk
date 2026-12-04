import { describe, expect, it } from 'vitest'
import { findAzureDownload, fromAws, fromAzure, fromGoogle } from '@/core/cloud/feeds'
import { CloudRangeIndex } from '@/core/cloud/match'
import { parseIp } from '@/core/ip'

const FETCHED = '2026-12-04T12:00:00.000Z'

// Trimmed-down copies of the real feeds' shapes.
const azure = fromAzure(
  {
    changeNumber: 428,
    cloud: 'Public',
    values: [
      {
        name: 'AzureCloud',
        properties: {
          region: '',
          systemService: '',
          addressPrefixes: ['20.32.0.0/11', '2603:1000::/24'],
        },
      },
      {
        name: 'Storage',
        properties: {
          region: '',
          systemService: 'AzureStorage',
          addressPrefixes: ['20.38.96.0/19'],
        },
      },
      {
        name: 'Storage.WestEurope',
        properties: {
          region: 'westeurope',
          systemService: 'AzureStorage',
          addressPrefixes: ['20.38.96.0/19', '20.38.108.0/23'],
        },
      },
    ],
  },
  'https://download.microsoft.com/download/7/1/d/x/ServiceTags_Public_20261123.json',
  FETCHED,
)

const aws = fromAws(
  {
    syncToken: '1796394425',
    createDate: '2026-12-04-14-27-05',
    prefixes: [
      {
        ip_prefix: '3.4.12.4/32',
        region: 'eu-west-1',
        service: 'AMAZON',
        network_border_group: 'eu-west-1',
      },
      {
        ip_prefix: '3.4.12.4/32',
        region: 'eu-west-1',
        service: 'EC2',
        network_border_group: 'eu-west-1',
      },
      {
        ip_prefix: '15.230.0.0/16',
        region: 'us-east-1',
        service: 'AMAZON',
        network_border_group: 'us-east-1-bos-1',
      },
    ],
    ipv6_prefixes: [
      {
        ipv6_prefix: '2406:daba:f000::/40',
        region: 'ap-southeast-4',
        service: 'AMAZON',
        network_border_group: 'ap-southeast-4',
      },
    ],
  },
  FETCHED,
)

const google = fromGoogle(
  {
    syncToken: '1',
    creationTime: '2026-12-04T12:12:45.063639',
    prefixes: [
      {
        ipv4Prefix: '34.1.208.0/20',
        service: 'Google Cloud',
        scope: 'africa-south1',
      },
    ],
  },
  {
    syncToken: '2',
    creationTime: '2026-12-04T12:12:45.063639',
    prefixes: [{ ipv4Prefix: '8.8.8.0/24' }, { ipv4Prefix: '34.0.0.0/9' }],
  },
  FETCHED,
)

describe('feed converters', () => {
  it('keeps each prefix once with all its tags', () => {
    expect(azure.tags.map((t) => t.name)).toEqual(['AzureCloud', 'Storage', 'Storage.WestEurope'])
    expect(azure.prefixes).toContainEqual(['20.38.96.0/19', [1, 2]])
    expect(azure.tags[2]).toEqual({
      name: 'Storage.WestEurope',
      service: 'AzureStorage',
      region: 'westeurope',
    })
    expect(azure.tags[0]).toEqual({ name: 'AzureCloud' })
    expect(aws.prefixes).toContainEqual(['3.4.12.4/32', [0, 1]])
  })

  it('records each feed edition and when it was published', () => {
    expect(azure.feeds[0]).toMatchObject({
      version: 'change 428',
      published: '2026-11-23',
    })
    expect(aws.feeds[0]).toMatchObject({
      version: 'sync 1796394425',
      published: '2026-12-04T14:27:05Z',
    })
    expect(google.feeds.map((f) => f.published)).toEqual(['2026-12-04T12:12:45.063639Z', '2026-12-04T12:12:45.063639Z'])
  })

  it('notes an AWS border group only when it differs from the region', () => {
    expect(aws.tags.find((t) => t.region === 'us-east-1')?.note).toBe('border group us-east-1-bos-1')
    expect(aws.tags.find((t) => t.region === 'eu-west-1')?.note).toBeUndefined()
  })

  it("finds the newest service tags file on Microsoft's download page", () => {
    const page = `<a href="https://download.microsoft.com/download/7/1/d/a/ServiceTags_Public_20261116.json">old</a>
      "url":"https://download.microsoft.com/download/7/1/d/b/ServiceTags_Public_20261123.json"`
    expect(findAzureDownload(page)).toBe('https://download.microsoft.com/download/7/1/d/b/ServiceTags_Public_20261123.json')
    expect(findAzureDownload('<html>nothing here</html>')).toBeUndefined()
  })
})

describe('CloudRangeIndex', () => {
  it('returns every containing prefix, most specific first, with its tags', () => {
    const m = new CloudRangeIndex(azure).match(parseIp('20.38.108.10'))
    expect(m.map((x) => x.prefix)).toEqual(['20.38.108.0/23', '20.38.96.0/19', '20.32.0.0/11'])
    expect(m[0]!.tags.map((t) => t.name)).toEqual(['Storage.WestEurope'])
    expect(m[1]!.tags.map((t) => t.name)).toEqual(['Storage', 'Storage.WestEurope'])
  })

  it('matches IPv6 and misses addresses outside every range', () => {
    expect(new CloudRangeIndex(aws).match(parseIp('2406:daba:f000::1'))[0]?.tags[0]).toMatchObject({ name: 'AMAZON', region: 'ap-southeast-4' })
    expect(new CloudRangeIndex(aws).match(parseIp('192.0.2.1'))).toEqual([])
  })

  it('tells Google Cloud apart from the rest of Google', () => {
    const g = new CloudRangeIndex(google)
    expect(g.match(parseIp('34.1.210.1')).map((x) => x.tags[0]!.service)).toEqual(['Google Cloud', 'Google services'])
    expect(g.match(parseIp('8.8.8.8')).map((x) => x.tags[0]!.service)).toEqual(['Google services'])
  })

  it('keeps prefixes that fail to parse aside instead of dropping them silently', () => {
    const idx = new CloudRangeIndex({
      ...aws,
      prefixes: [...aws.prefixes, ['not-a-prefix', [0]]],
    })
    expect(idx.skipped).toEqual(['not-a-prefix'])
    expect(idx.size).toBe(aws.prefixes.length)
  })
})
