import { describe, expect, it } from 'vitest'
import { readInputs, workloadById } from '@/core/azure/workload-sizing'
import { layoutPlan } from '@/core/plan'
import { addWorkload, SIZING_PARAMS } from '@/tools/planner/workload-plan'

const relayout = (text: string) => layoutPlan(text, 'azure')
const ctxFor = (text: string) => ({ text, layout: relayout(text), relayout })

const workload = workloadById('aks-cni')
const subnets = workload.size(readInputs(workload, {})).ranges.filter((r) => r.azureSubnet)

describe('addWorkload', () => {
  it('has Azure subnets to add for the workload used here', () => {
    expect(subnets.length).toBeGreaterThan(0)
  })

  it('adds the subnets to an existing network, placed and pinned', () => {
    const text = addWorkload(ctxFor('vnet vnet-app 10.0.0.0/16\n  web /24\n'), workload, subnets, 0)
    const layout = relayout(text)
    expect(layout.errors).toBe(0)
    const names = layout.networks[0]!.subnets.map((s) => s.name)
    for (const r of subnets) expect(names).toContain(r.name.trim().replace(/\s+/g, '-'))
    // Every new line carries an address, so later edits don't move it.
    for (const line of text.split('\n').slice(2).filter(Boolean)) expect(line).toMatch(/ 10\.0\.\d+\.\d+\/\d+$/)
  })

  it('adds a new VNet sized to fit when the plan has a supernet', () => {
    const text = addWorkload(ctxFor('supernet 10.20.0.0/16\n'), workload, subnets, 'new')
    expect(text).toMatch(/\n\nvnet vnet-aks-cni \/\d+\n/)
    expect(relayout(text).errors).toBe(0)
  })

  it('leaves the address space to the user when there is no supernet', () => {
    const text = addWorkload(ctxFor(''), workload, subnets, 'new')
    expect(text.startsWith('vnet vnet-aks-cni\n')).toBe(true)
    expect(relayout(text).allIssues.map((i) => i.message)).toContain('Add an address space, e.g. vnet vnet-aks-cni 10.0.0.0/16')
  })
})

it('owns the workload and every input parameter, none of them the planner’s own', () => {
  expect(SIZING_PARAMS).toContain('sizing')
  expect(SIZING_PARAMS).toContain('nodes')
  for (const own of ['plan', 'rules', 'azure-rules']) expect(SIZING_PARAMS).not.toContain(own)
})
