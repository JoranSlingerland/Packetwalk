import { describe, expect, it } from 'vitest'
import { prefixFor, readInputs, workloadById, WORKLOADS } from '@/core/azure/workload-sizing'

const size = (id: string, raw: Record<string, string> = {}) => {
  const w = workloadById(id)
  return w.size(readInputs(w, raw))
}

describe('prefixFor', () => {
  it('leaves room for Azure’s five reserved addresses', () => {
    expect(prefixFor(11)).toBe(28)
    expect(prefixFor(12)).toBe(27)
    expect(prefixFor(1581)).toBe(21)
  })
  it('never goes below the minimum size', () => {
    expect(prefixFor(1)).toBe(29)
    expect(prefixFor(1, { minPrefix: 27 })).toBe(27)
  })
  it('counts every address for ranges outside the VNet', () => {
    expect(prefixFor(256, { azureSubnet: false, minPrefix: 32 })).toBe(24)
    expect(prefixFor(257, { azureSubnet: false, minPrefix: 32 })).toBe(23)
  })
})

describe('workloads', () => {
  it('Azure CNI matches Microsoft’s worked example: 50 nodes + 1 surge, 30 pods = 1,581 → /21', () => {
    const r = size('aks-cni', { nodes: '50', surge: '1', pods: '30' }).ranges[0]!
    expect([r.needed, r.prefix]).toEqual([1581, 21])
  })

  it('Overlay needs one address per node and a /24 of pods per node', () => {
    const r = size('aks-overlay', { nodes: '50', surge: '1' }).ranges
    expect(r.map((x) => [x.needed, x.prefix])).toEqual([
      [51, 26],
      [51 * 256, 18],
    ])
  })

  it('dynamic pod IPs round pods up to batches of 16 and warns past /16', () => {
    const r = size('aks-dynamic', { nodes: '50', surge: '1', pods: '110' })
    expect(r.ranges[1]!.needed).toBe(51 * 112)
    expect(r.warnings).toEqual([])
    expect(size('aks-dynamic', { nodes: '1000', pods: '250' }).warnings[0]).toMatch(/up to \/16/)
  })

  it('kubenet warns about its retirement', () => {
    expect(size('aks-kubenet').warnings[0]).toMatch(/31 March 2028/)
  })

  it('App Service doubles the instances, at least /28', () => {
    expect(size('app-service', { instances: '2' }).ranges[0]).toMatchObject({ needed: 4, prefix: 28, delegation: 'Microsoft.Web/serverFarms' })
    expect(size('app-service', { instances: '25' }).ranges[0]!.prefix).toBe(26)
  })

  it('Container Apps and PostgreSQL use their documented minimums', () => {
    expect(size('container-apps', { ips: '0' }).ranges[0]!.prefix).toBe(27)
    expect(size('container-apps-consumption').ranges[0]!.prefix).toBe(23)
    expect(size('postgres-flex').ranges[0]).toMatchObject({ prefix: 28, delegation: 'Microsoft.DBforPostgreSQL/flexibleServers' })
  })

  it('SQL Managed Instance uses Microsoft’s formula, at least /27', () => {
    expect(size('sql-mi', { gp: '2', bc: '0', bczr: '0', vmg: '1' }).ranges[0]!.prefix).toBe(27)
    const r = size('sql-mi', { gp: '2', bc: '3', bczr: '1', vmg: '2' }).ranges[0]!
    expect(r.why).toContain('= 61 addresses')
    expect(r.prefix).toBe(26)
  })

  it('clamps inputs and falls back to defaults', () => {
    const w = workloadById('aks-cni')
    expect(readInputs(w, { nodes: '-4', pods: '999', surge: 'x' })).toEqual({ nodes: 1, surge: 1, pods: 250 })
    expect(workloadById('nope').id).toBe(WORKLOADS[0]!.id)
  })
})
