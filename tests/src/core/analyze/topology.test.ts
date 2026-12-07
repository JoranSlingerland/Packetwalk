import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildTopology } from '@/core/analyze/topology'
import { buildEstate } from '@/core/checks'
import { importFile, type Row } from '@/core/imports'
import { QUERIES } from '@/tools/queries/library'

const exportsDir = join(import.meta.dirname, '../../../corpus/estate/exports')

function topology(tweak: Partial<Record<string, (rows: Row[]) => Row[]>> = {}, only?: string[]) {
  const files = QUERIES.filter((q) => !only || only.includes(q.id)).map((q) => {
    const r = importFile(`${q.id}.json`, readFileSync(join(exportsDir, `${q.id}.json`), 'utf8'), QUERIES)
    if ('error' in r) throw new Error(r.error)
    return tweak[q.id] ? { ...r.file, rows: tweak[q.id]!(structuredClone(r.file.rows)) } : r.file
  })
  const t = buildTopology(buildEstate(files))
  const name = new Map(t.nodes.map((n) => [n.id, n.name]))
  const edges = t.edges.map((e) => ({
    kind: e.kind,
    between: [name.get(e.a)!, name.get(e.b)!].sort((x, y) => x.localeCompare(y)).join(' – '),
    issues: e.issues.map((i) => `${i.severity}: ${i.text}`),
  }))
  return { t, edges, node: (n: string) => t.nodes.find((x) => x.name === n)! }
}

describe('topology of the sample estate', () => {
  const { t, edges, node } = topology()

  it('draws every VNet, the vWAN hub and the on-prem sites', () => {
    expect(t.nodes.map((n) => `${n.kind} ${n.name}`).sort()).toEqual([
      'site lgw-dc1',
      'site lgw-dc2',
      'site site-branch1',
      'vnet vnet-hub',
      'vnet vnet-legacy',
      'vnet vnet-spoke1',
      'vnet vnet-spoke2',
      'vnet vnet-spoke3',
      'vwan-hub vhub-neu',
    ])
  })

  it('pairs both sides of a peering into one line, and maps a vWAN spoke to its hub', () => {
    expect(edges.filter((e) => e.kind === 'peering').map((e) => e.between)).toEqual([
      'vnet-hub – vnet-spoke1',
      'vnet-hub – vnet-spoke2',
      'vhub-neu – vnet-spoke3',
    ])
    expect(edges.filter((e) => e.kind === 'vpn').map((e) => e.between)).toEqual(['lgw-dc1 – vnet-hub', 'lgw-dc2 – vnet-hub', 'site-branch1 – vhub-neu'])
  })

  it('flags only the peering that is out of sync', () => {
    expect(edges.filter((e) => e.issues.length)).toEqual([
      { kind: 'peering', between: 'vnet-hub – vnet-spoke2', issues: ['warning: spoke2-to-hub on vnet-spoke2 is LocalNotInSync'] },
    ])
  })

  it('puts the hub above its spokes and the sites above the hub, and keeps every box inside', () => {
    expect(node('lgw-dc1').y).toBeLessThan(node('vnet-hub').y)
    expect(node('vnet-hub').y).toBeLessThan(node('vnet-spoke1').y)
    expect(node('vnet-spoke1').y).toBe(node('vnet-spoke2').y)
    expect(node('vnet-legacy').y).toBeGreaterThan(node('vnet-spoke1').y)
    for (const n of t.nodes) {
      expect(n.x - 98).toBeGreaterThanOrEqual(0)
      expect(n.x + 98).toBeLessThanOrEqual(t.width)
      expect(n.y + 33).toBeLessThanOrEqual(t.height)
    }
  })

  it('marks the hub as having a gateway and forwarding traffic', () => {
    expect(node('vnet-hub').gateway).toBe(true)
    expect(node('vnet-hub').forwarders).toEqual(['nic-hub-nva01', 'nic-hub-nva02', 'afw-hub'])
  })
})

describe('mismatched peering flags', () => {
  const peering = (vnet: string, change: Record<string, unknown>) => (rows: Row[]) =>
    rows.map((r) => (r.vnet === vnet && !String(r.peering).startsWith('RemoteVnet') ? { ...r, ...change } : r))
  const issuesOf = (tweak: Parameters<typeof topology>[0]) => topology(tweak).edges.flatMap((e) => e.issues)

  it('one side only', () => {
    const t = topology({ peerings: (rows) => rows.filter((r) => r.peering !== 'hub-to-spoke1') })
    expect(t.edges.find((e) => e.between === 'vnet-hub – vnet-spoke1')?.issues).toEqual([
      'error: Only one side: spoke1-to-hub on vnet-spoke1 has no peering back',
    ])
  })

  it('disconnected', () => {
    expect(issuesOf({ peerings: peering('vnet-spoke1', { state: 'Disconnected' }) })).toContain('error: spoke1-to-hub on vnet-spoke1 is Disconnected')
  })

  it('remote gateways without gateway transit', () => {
    expect(issuesOf({ peerings: peering('vnet-hub', { allowGatewayTransit: false }) })).toContain(
      "error: vnet-spoke1 uses remote gateways, but vnet-hub doesn't allow gateway transit",
    )
  })

  it('forwarded traffic refused from a VNet that forwards', () => {
    expect(issuesOf({ peerings: peering('vnet-spoke1', { allowForwardedTraffic: false }) })).toContain(
      'warning: spoke1-to-hub on vnet-spoke1 refuses forwarded traffic, but the other side forwards (nic-hub-nva01, nic-hub-nva02, afw-hub)',
    )
  })

  it('a peer outside the imports is drawn, but not called one-sided', () => {
    const t = topology({ vnets: (rows) => rows.filter((r) => r.vnet !== 'vnet-spoke1') })
    expect(t.node('vnet-spoke1').kind).toBe('external')
    expect(t.edges.find((e) => e.between === 'vnet-hub – vnet-spoke1')?.issues).toEqual([])
  })
})
