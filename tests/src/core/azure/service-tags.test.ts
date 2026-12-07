import { describe, expect, it } from 'vitest'
import { compareEditions, findTag, prefixList, queryTags, readServiceTagsFile, serviceTagData } from '@/core/azure/service-tags'
import { formatCidr } from '@/core/ip'

/** A few tags in the shape of Microsoft's ServiceTags_Public_<date>.json, with documentation addresses. */
const FILE = {
  changeNumber: 312,
  cloud: 'Public',
  values: [
    {
      name: 'Storage',
      id: 'Storage',
      properties: {
        changeNumber: 90,
        region: '',
        regionId: 0,
        platform: 'Azure',
        systemService: 'AzureStorage',
        addressPrefixes: ['198.51.100.0/24', '203.0.113.0/24', '2001:db8:10::/48'],
      },
    },
    {
      name: 'Storage.WestEurope',
      id: 'Storage.WestEurope',
      properties: {
        changeNumber: 40,
        region: 'westeurope',
        regionId: 18,
        platform: 'Azure',
        systemService: 'AzureStorage',
        addressPrefixes: ['198.51.100.0/25', '2001:db8:10:1::/64'],
      },
    },
    {
      name: 'AzureCloud.westeurope',
      id: 'AzureCloud.westeurope',
      properties: {
        changeNumber: 77,
        region: 'westeurope',
        regionId: 18,
        platform: 'Azure',
        systemService: '',
        addressPrefixes: ['198.51.100.0/23', 'not-a-prefix'],
      },
    },
    {
      name: 'AzureFrontDoor.Backend',
      id: 'AzureFrontDoor.Backend',
      properties: { changeNumber: 12, region: '', regionId: 0, platform: 'Azure', systemService: 'AzureFrontDoor', addressPrefixes: ['192.0.2.0/26'] },
    },
  ],
}

const data = serviceTagData(readServiceTagsFile('ServiceTags_Public_20261130.json', JSON.stringify(FILE), new Date('2026-12-07T10:00:00Z')))

describe('service tags', () => {
  it('reads the file, with its version and publish date from the name', () => {
    expect(data.file.feeds[0]).toMatchObject({ title: 'Azure service tags (Public)', version: 'change 312', published: '2026-11-30' })
    expect(data.tags.map((t) => t.name)).toEqual(['AzureCloud.westeurope', 'AzureFrontDoor.Backend', 'Storage', 'Storage.WestEurope'])
    expect(data.skipped).toEqual(['not-a-prefix'])
  })

  it('refuses a file that is not a service tags list', () => {
    expect(() => readServiceTagsFile('x.json', '{ nope')).toThrow('x.json is not JSON.')
    expect(() => readServiceTagsFile('x.json', '{"data": []}')).toThrow(/not a service tags file/)
  })

  it('finds the tags holding an address, most specific first', () => {
    const r = queryTags(data, '198.51.100.20')
    expect(r.kind).toBe('address')
    if (r.kind !== 'address') return
    expect(r.hits.map((h) => [h.tag.name, h.matched.map(formatCidr).join(' ')])).toEqual([
      ['Storage.WestEurope', '198.51.100.0/25'],
      ['Storage', '198.51.100.0/24'],
      ['AzureCloud.westeurope', '198.51.100.0/23'],
    ])
    expect(queryTags(data, '2001:db8:10:1::5')).toMatchObject({ hits: [{ tag: { name: 'Storage.WestEurope' } }, { tag: { name: 'Storage' } }] })
  })

  it('finds the tags overlapping a prefix, and says which hold all of it', () => {
    const r = queryTags(data, '198.51.100.0/24')
    if (r.kind !== 'prefix') throw new Error(r.kind)
    expect(r.hits.map((h) => [h.tag.name, h.whole])).toEqual([
      ['Storage.WestEurope', false],
      ['Storage', true],
      ['AzureCloud.westeurope', true],
    ])
  })

  it('searches names, services and regions, an exact name first', () => {
    const r = queryTags(data, 'storage')
    if (r.kind !== 'name') throw new Error(r.kind)
    expect(r.tags.map((t) => t.name)).toEqual(['Storage', 'Storage.WestEurope'])
    expect(queryTags(data, 'westeurope')).toMatchObject({ tags: [{ name: 'AzureCloud.westeurope' }, { name: 'Storage.WestEurope' }] })
    expect(queryTags(data, '  ')).toEqual({ kind: 'empty' })
  })

  it("lists a tag's prefixes for copying", () => {
    const tag = findTag(data, 'storage')!
    expect(tag).toMatchObject({ service: 'AzureStorage' })
    expect(tag.region).toBeUndefined()
    expect(prefixList(tag, 4)).toBe('198.51.100.0/24\n203.0.113.0/24')
    expect(prefixList(tag, 6)).toBe('2001:db8:10::/48')
  })
})

describe('comparing editions', () => {
  // The next edition: Storage.WestEurope grows, Front Door goes, a new tag appears, the rest stays.
  const next = structuredClone(FILE)
  next.changeNumber = 313
  next.values[1]!.properties.addressPrefixes.push('203.0.113.0/26')
  next.values[1]!.properties.addressPrefixes.splice(1, 1)
  next.values.splice(3, 1)
  next.values.push({
    ...structuredClone(FILE.values[3]!),
    name: 'AzureMonitor',
    id: 'AzureMonitor',
    properties: { ...FILE.values[3]!.properties, addressPrefixes: ['192.0.2.64/26'] },
  })
  const newer = serviceTagData(readServiceTagsFile('ServiceTags_Public_20261207.json', JSON.stringify(next)))
  const c = compareEditions(data, newer)

  it('lists new and gone tags', () => {
    expect(c.newTags.map((t) => t.name)).toEqual(['AzureMonitor'])
    expect(c.goneTags.map((t) => t.name)).toEqual(['AzureFrontDoor.Backend'])
  })

  it('lists the prefixes added to and removed from each tag, and counts the rest', () => {
    expect(c.changed.map((t) => [t.name, t.added.map(formatCidr), t.removed.map(formatCidr)])).toEqual([
      ['Storage.WestEurope', ['203.0.113.0/26'], ['2001:db8:10:1::/64']],
    ])
    expect(c.unchanged).toBe(2)
  })

  it('finds nothing between an edition and itself', () => {
    expect(compareEditions(data, data)).toEqual({ newTags: [], goneTags: [], changed: [], unchanged: 4 })
  })
})
