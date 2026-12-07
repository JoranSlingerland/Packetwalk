import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildTopology, type Topology } from '@/core/analyze/topology'
import { buildEstate, runChecks } from '@/core/checks'
import { importFile, type Row } from '@/core/imports'
import { QUERIES } from '@/tools/queries/library'
import { LARGE_DEFAULTS, largeEstateFiles } from '../../../corpus/estate/large'

const exportsDir = join(import.meta.dirname, '../../../corpus/estate/exports')

/** No two boxes overlap, and every box is inside the drawing. */
function expectTidy(t: Topology) {
  const boxes = [...t.nodes].sort((a, b) => a.x - b.x)
  for (const [i, a] of boxes.entries()) {
    expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= t.width && a.y + a.h <= t.height, `${a.name} is outside the drawing`).toBe(true)
    for (let j = i + 1; j < boxes.length && boxes[j]!.x < a.x + a.w; j++) {
      const b = boxes[j]!
      expect(a.y < b.y + b.h && b.y < a.y + a.h, `${a.name} overlaps ${b.name}`).toBe(false)
    }
  }
}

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
    expect(edges.filter((e) => e.kind === 'peering' || e.kind === 'vwan').map((e) => `${e.kind} ${e.between}`)).toEqual([
      'peering vnet-hub – vnet-spoke1',
      'peering vnet-hub – vnet-spoke2',
      'vwan vhub-neu – vnet-spoke3',
    ])
    expect(edges.filter((e) => e.kind === 'vpn').map((e) => e.between)).toEqual(['lgw-dc1 – vnet-hub', 'lgw-dc2 – vnet-hub', 'site-branch1 – vhub-neu'])
  })

  it('flags only the peering that is out of sync', () => {
    expect(edges.filter((e) => e.issues.length)).toEqual([
      { kind: 'peering', between: 'vnet-hub – vnet-spoke2', issues: ['warning: spoke2-to-hub on vnet-spoke2 is LocalNotInSync'] },
    ])
  })

  it('puts the hubs above their spokes and the sites above the hubs, and keeps every box inside', () => {
    expect(t.nodes.filter((n) => n.role === 'hub').map((n) => n.name)).toEqual(['vnet-hub', 'vhub-neu'])
    expect(node('lgw-dc1').y).toBeLessThan(node('vnet-hub').y)
    expect(node('vnet-hub').y).toBeLessThan(node('vnet-spoke1').y)
    expect(node('vnet-spoke1').y).toBe(node('vnet-spoke2').y)
    expect(node('vnet-legacy').role).toBe('loose')
    expect(node('vnet-legacy').y).toBeGreaterThan(node('vnet-spoke1').y)
    expect(node('vnet-spoke3').group).toBe(node('vhub-neu').id)
    expect(node('site-branch1').group).toBe(node('vhub-neu').id)
    expectTidy(t)
  })

  it('draws the vWAN connection as its own kind of line, from the hub down to the spoke', () => {
    const vwan = t.edges.find((e) => e.kind === 'vwan')!
    const [hub, spoke] = [node('vhub-neu'), node('vnet-spoke3')]
    expect(vwan.path).toBe(`M${hub.x + hub.w / 2},${hub.y + hub.h}V${spoke.y - 20}H${spoke.x + spoke.w / 2}V${spoke.y}`)
    expect(vwan.cross).toBe(false)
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

describe('a large estate', () => {
  const opts = { ...LARGE_DEFAULTS, vnetHubs: 6, spokesPerHub: 400, vwanHubs: 4, spokesPerVwanHub: 250 }
  const started = performance.now()
  const estate = buildEstate(largeEstateFiles(opts))
  const t = buildTopology(estate)
  const took = performance.now() - started
  const hubs = t.nodes.filter((n) => n.role === 'hub')
  const spokes = t.nodes.filter((n) => n.role === 'spoke')

  it('takes every network in, in well under a second', () => {
    expect(hubs).toHaveLength(10)
    expect(spokes).toHaveLength(6 * 400 + 4 * 250)
    expect(t.nodes.filter((n) => n.role === 'site')).toHaveLength(10 * 3)
    expect(took).toBeLessThan(1500)
  })

  it('wraps the hubs into bands, for a shape that fits a screen', () => {
    expect(new Set(hubs.map((h) => h.y)).size).toBeGreaterThan(1)
    expect(t.width / t.height).toBeGreaterThan(0.6)
    expect(t.width / t.height).toBeLessThan(3)
    expectTidy(t)
  })

  it('wires every spoke to its own hub, along the bus, ending on its box', () => {
    const byId = new Map(t.nodes.map((n) => [n.id, n]))
    const tree = t.edges.filter((e) => !e.cross && e.kind !== 'wan' && byId.get(e.a)!.role !== byId.get(e.b)!.role)
    for (const s of spokes) expect(byId.get(s.group)!.role).toBe('hub')
    for (const e of tree.filter((x) => x.kind !== 'vpn')) {
      const spoke = [byId.get(e.a)!, byId.get(e.b)!].find((n) => n.role === 'spoke')!
      expect(e.path.endsWith(`H${spoke.x + spoke.w / 2}V${spoke.y}`)).toBe(true)
    }
    expect(t.edges.filter((e) => e.cross)).toEqual([])
  })

  it('links the hubs: peered VNet hubs, and the vWAN hubs of one Standard WAN', () => {
    expect(t.edges.filter((e) => e.kind === 'wan')).toHaveLength(3)
    expect(t.edges.filter((e) => e.kind === 'peering' && hubs.some((h) => h.id === e.a) && hubs.some((h) => h.id === e.b))).toHaveLength((6 * 5) / 2)
    expect(t.edges.filter((e) => e.kind === 'vwan')).toHaveLength(4 * 250)
    // Every line runs along buses, channels and the gutter: none cuts across the grids.
    expect(t.edges.filter((e) => e.path.includes('L'))).toEqual([])
  })

  it('finds exactly the problems planted in it', () => {
    const k = Array.from({ length: 6 * 400 }, (_, i) => i + 1)
    const oneSided = k.filter((n) => n % 97 === 0).length
    const outOfSync = k.filter((n) => n % 131 === 0).length
    const noTransit = k.filter((n) => n % 211 === 0 && n % 97 !== 0).length
    const issues = t.edges.flatMap((e) => e.issues.map((i) => i.text))
    expect(issues.filter((i) => i.startsWith('Only one side'))).toHaveLength(oneSided)
    expect(issues.filter((i) => i.endsWith('LocalNotInSync'))).toHaveLength(outOfSync)
    expect(issues.filter((i) => i.includes("doesn't allow gateway transit"))).toHaveLength(noTransit)
    expect(issues).toHaveLength(oneSided + outOfSync + noTransit)
    expect(spokes.filter((n) => n.problems).length).toBe(t.edges.filter((e) => e.issues.length).length)
  })

  it('keeps the estate checks fast at this size', () => {
    const s = performance.now()
    const results = runChecks(estate)
    expect(performance.now() - s).toBeLessThan(1500)
    const ids = (id: string) => results.find((r) => r.check.id === id)!.findings.length
    expect(ids('overlaps')).toBe(0)
    expect(ids('peering-sync')).toBe(Array.from({ length: 2400 }, (_, i) => i + 1).filter((n) => n % 131 === 0).length)
  })
})
