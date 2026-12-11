import { WORKLOADS, type SizedRange, type Workload } from '@/core/azure/workload-sizing'
import { addSubnet, type PlanLayout } from '@/core/plan'

/** The query parameters the panel owns: the workload and every workload's inputs. */
export const SIZING_PARAMS = ['sizing', ...new Set(WORKLOADS.flatMap((w) => w.inputs.map((i) => i.key)))]

const subnetName = (r: SizedRange) => r.name.trim().replace(/\s+/g, '-')

/** The smallest IPv4 prefix that holds all of these subnets. */
function fittingPrefix(subnets: SizedRange[]): number {
  const total = subnets.reduce((n, r) => n + 2 ** (32 - r.prefix), 0)
  return 32 - Math.ceil(Math.log2(Math.max(total, 1)))
}

/**
 * The plan with the workload's subnets added: into an existing network (each placed and pinned
 * like the Add subnet control does), or as a new VNet at the end.
 */
export function addWorkload(
  ctx: { text: string; layout: PlanLayout; relayout: (text: string) => PlanLayout },
  workload: Workload,
  subnets: SizedRange[],
  target: number | 'new',
): string {
  if (target === 'new') {
    const name = `vnet-${workload.id}`
    // With a supernet the planner carves the VNet out of it; without one it asks for an address space.
    const vnet = ctx.layout.supernet ? `vnet ${name} /${fittingPrefix(subnets)}` : `vnet ${name}`
    const body = [vnet, ...subnets.map((r) => `  ${subnetName(r)} /${r.prefix}`)]
    const text = ctx.text.replace(/\s*$/, '')
    return `${text ? `${text}\n\n` : ''}${body.join('\n')}\n`
  }
  let text = ctx.text
  let layout = ctx.layout
  for (const r of subnets) {
    text = addSubnet(text, layout, target, { name: subnetName(r), prefix: r.prefix }, ctx.relayout).text
    layout = ctx.relayout(text)
  }
  return text
}
