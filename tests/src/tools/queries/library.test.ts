import { describe, expect, it } from 'vitest'
import { cliCommand, QUERIES } from '@/tools/queries/library'

describe('query library', () => {
  it('loads every query in queries/', () => {
    expect(QUERIES.map((q) => q.id)).toEqual([
      'vnets',
      'peerings',
      'nsgs',
      'route-tables',
      'nics',
      'private-endpoints',
      'private-dns-zones',
      'private-dns-records',
      'hybrid',
      'vwan-hubs',
      'vwan-gateways',
      'vwan-sites',
      'firewalls',
      'firewall-rules',
    ])
  })

  it.each(QUERIES.map((q) => [q.id, q] as const))('%s has a title, what it feeds, a table and named columns', (_, q) => {
    expect(q.title).not.toBe(q.id)
    expect(q.feeds.length).toBeGreaterThan(0)
    expect(['resources', 'networkresources', 'dnsresources']).toContain(q.table)
    expect(q.columns.length).toBeGreaterThan(2)
    expect(q.columns.every((c) => /^[A-Za-z_]\w*$/.test(c))).toBe(true)
    expect(new Set(q.columns).size).toBe(q.columns.length)
  })

  it('keeps the columns the route table parser reads', () => {
    expect(QUERIES.find((q) => q.id === 'route-tables')!.columns).toEqual([
      'routeTable',
      'resourceGroup',
      'subscriptionId',
      'disableBgp',
      'routeName',
      'prefix',
      'nextHopType',
      'nextHopIp',
    ])
  })

  it('tells results apart by their columns', () => {
    const keys = QUERIES.map((q) => [...q.columns].sort().join(','))
    expect(new Set(keys).size).toBe(QUERIES.length)
  })

  it('writes a one-line CLI command with the comments taken out', () => {
    const cmd = cliCommand(QUERIES[0]!)
    expect(cmd).toMatch(/^az graph query -q "resources \| where type =~ 'microsoft\.network\/virtualnetworks' \| mv-expand/)
    expect(cmd).not.toContain('\n')
    expect(cmd).not.toContain('//')
    expect(cmd.endsWith('--first 1000 -o json > vnets.json')).toBe(true)
  })
})
