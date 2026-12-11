import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Plus, X } from 'lucide-react'
import { CopyButton } from '@/components/copy-button'
import { Muted, Section } from '@/components/tool-page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { readInputs, usableIn, workloadById, WORKLOADS, type SizedRange } from '@/core/azure/workload-sizing'
import { type PlannerContext } from './shared'
import { addWorkload, SIZING_PARAMS } from './workload-plan'

const fmt = (n: number) => n.toLocaleString('en-US')

const GROUPS = [...new Set(WORKLOADS.map((w) => w.group))]

function RangeCard({ r }: { r: SizedRange }) {
  return (
    <li className="space-y-1.5 rounded-lg border p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted-foreground">{r.label}</span>
        <CopyButton text={`/${r.prefix}`} />
      </div>
      <div className="font-mono text-3xl font-semibold">/{r.prefix}</div>
      <p className="text-sm">
        Needs <span className="font-mono">{fmt(r.needed)}</span>; a /{r.prefix} gives{' '}
        <span className="font-mono">{fmt(usableIn(r.prefix, r.azureSubnet))}</span>
        {r.azureSubnet ? ' usable after Azure’s 5 reserved' : ' addresses'}.
      </p>
      <p className="text-sm text-muted-foreground">{r.why}</p>
      {r.delegation && (
        <p className="text-sm">
          Delegate to <span className="font-mono">{r.delegation}</span>
        </p>
      )}
    </li>
  )
}

/** Workload sizing inside the planner: Microsoft's sizing rules for a workload, and a button that adds the subnets to the plan. */
export function WorkloadPanel({ ctx, onAdd, onClose }: { ctx: PlannerContext; onAdd: (text: string) => void; onClose: () => void }) {
  const [params, setParams] = useSearchParams()
  const workload = workloadById(params.get('sizing') ?? '')
  const values = readInputs(workload, Object.fromEntries(workload.inputs.map((i) => [i.key, params.get(i.key) ?? undefined])))
  const result = workload.size(values)
  const subnets = result.ranges.filter((r) => r.azureSubnet)
  const networks = ctx.layout.networks
  const [chosen, setTarget] = useState<string>('')
  const target: number | 'new' = chosen === 'new' || networks.length === 0 ? 'new' : chosen === '' ? 0 : Math.min(Number(chosen), networks.length - 1)

  // From the address bar as it is now, so the plan the editor just wrote isn't put back.
  const update = (change: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(window.location.search)
    change(p)
    setParams(p, { replace: true })
  }
  const pick = (id: string) =>
    update((p) => {
      for (const k of SIZING_PARAMS) p.delete(k)
      p.set('sizing', id)
    })

  return (
    <Section
      title="Size for a workload"
      actions={
        <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close workload sizing">
          <X />
        </Button>
      }
    >
      <Muted>How big a subnet AKS and other Azure services need, from Microsoft&apos;s sizing rules. Every result says how it was worked out.</Muted>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="ws-workload">Workload</Label>
          <NativeSelect id="ws-workload" className="w-full sm:w-96" value={workload.id} onChange={(e) => pick(e.target.value)}>
            {GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {WORKLOADS.filter((w) => w.group === g).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
        </div>
        {workload.inputs.map((i) => (
          <div key={i.key} className="space-y-2">
            <Label htmlFor={`ws-${i.key}`}>{i.label}</Label>
            <Input
              id={`ws-${i.key}`}
              type="number"
              inputMode="numeric"
              min={i.min}
              max={i.max}
              className="w-32 font-mono"
              value={params.get(i.key) ?? String(i.default)}
              onChange={(e) => update((p) => p.set(i.key, e.target.value))}
              title={i.help}
            />
          </div>
        ))}
      </div>
      {workload.inputs.some((i) => i.help) && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {workload.inputs
            .filter((i) => i.help)
            .map((i) => (
              <li key={i.key}>
                <span className="font-medium">{i.label}:</span> {i.help}
              </li>
            ))}
        </ul>
      )}

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {result.ranges.map((r) => (
          <RangeCard key={r.label} r={r} />
        ))}
      </ul>
      {result.warnings.map((w) => (
        <p key={w} className="text-sm text-amber-700 dark:text-amber-400">
          {w}
        </p>
      ))}
      {result.notes.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <Muted>
        These are the smallest sizes that work. Leave room to grow: most of these subnets can&apos;t be resized while in use.{' '}
        {workload.sources.map((s, i) => (
          <a key={s} className="underline" href={s} target="_blank" rel="noreferrer">
            {i === 0 ? 'Microsoft docs' : ` (${i + 1})`}
          </a>
        ))}
      </Muted>

      {subnets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
          <Button type="button" size="sm" onClick={() => onAdd(addWorkload(ctx, workload, subnets, target))}>
            <Plus />
            Add {subnets.length === 1 ? 'the subnet' : `the ${subnets.length} subnets`} to
          </Button>
          <NativeSelect aria-label="Network to add the subnets to" className="h-8 w-56" value={String(target)} onChange={(e) => setTarget(e.target.value)}>
            {networks.map((n, i) => (
              <option key={n.line} value={i}>
                {n.name}
              </option>
            ))}
            <option value="new">a new VNet</option>
          </NativeSelect>
          {target === 'new' && !ctx.layout.supernet && <Muted>Then give the new VNet an address space.</Muted>}
        </div>
      )}
    </Section>
  )
}
