import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Gauge, Pin, Plus, Wand2 } from 'lucide-react'
import { AddressBar, type BarBlock } from '@/components/address-bar'
import { CopyButton } from '@/components/copy-button'
import { Segmented } from '@/components/segmented'
import { Muted, Section, ToolPage } from '@/components/tool-page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Tip } from '@/components/ui/tooltip'
import { purposeById } from '@/core/azure/subnet-rules'
import { WORKLOADS } from '@/core/azure/workload-sizing'
import { formatCidr, sizeOf } from '@/core/ip'
import {
  addNetwork,
  DEFAULT_EXAMPLE,
  freeNetworkName,
  hasUnpinned,
  layoutPlan,
  PLAN_EXAMPLES,
  pinAll,
  repack,
  toAzureCli,
  toBicep,
  toList,
  type PlanLayout,
  type NetworkRole,
  type PlanRules,
} from '@/core/plan'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'
import { AllAzureRules } from './AzureRules'
import { PlanEditor, type PlanEditorHandle } from './PlanEditor'
import { IssueList, NetworkCard } from './NetworkCard'
import { fmt, pct, ROLE_COLOR, type PlannerContext } from './shared'
import { WorkloadPanel } from './WorkloadPanel'
import { SIZING_PARAMS } from './workload-plan'

function Status({ layout }: { layout: PlanLayout }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {layout.errors > 0 && (
        <Badge variant="destructive">
          {layout.errors} error{layout.errors === 1 ? '' : 's'}
        </Badge>
      )}
      {layout.warnings > 0 && (
        <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
          {layout.warnings} warning{layout.warnings === 1 ? '' : 's'}
        </Badge>
      )}
      {layout.errors === 0 && layout.warnings === 0 && layout.networks.length > 0 && <Badge>All checks pass</Badge>}
    </div>
  )
}

/** The supernet as one bar: networks, avoided ranges and free space. */
function SupernetMap({ ctx }: { ctx: PlannerContext }) {
  const { layout } = ctx
  if (!layout.supernet) return null
  const sup = layout.supernet
  const inside = (c: { network: bigint; version: number }) => c.version === sup.version && c.network >= sup.network && c.network < sup.network + sizeOf(sup)
  const blocks: BarBlock[] = [
    ...layout.networks.flatMap((n) =>
      n.spaces.filter(inside).map((c) => ({
        cidr: c,
        label: n.name,
        tip: (
          <>
            <span className="font-medium">{n.name}</span> · {formatCidr(c)}
            <br />
            {fmt(sizeOf(c))} addresses · line {n.line + 1}
          </>
        ),
        className: cn(ROLE_COLOR[n.role], 'font-medium text-white'),
        error: n.issues.some((i) => i.severity === 'error'),
        active: ctx.activeLine === n.line,
        onHover: (on: boolean) => ctx.setHoverLine(on ? n.line : undefined),
        onSelect: () => ctx.goToLine(n.line),
      })),
    ),
    ...layout.avoid
      .filter(inside)
      .map((c) => ({ cidr: c, label: 'avoid', tip: <>Kept free: {formatCidr(c)}</>, className: 'bg-muted-foreground/35 text-foreground' })),
  ]
  const used = layout.networks.reduce((n, net) => n + net.spaces.filter(inside).reduce((m, c) => m + sizeOf(c), 0n), 0n)
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span>
          <span className="text-muted-foreground">Supernet</span> <span className="font-mono font-semibold">{formatCidr(sup)}</span>
        </span>
        <span className="text-muted-foreground">
          {fmt(used)} of {fmt(sizeOf(sup))} addresses in networks ({pct(used, sizeOf(sup))}%)
        </span>
      </div>
      <AddressBar range={sup} blocks={blocks} label={`Address map of the supernet ${formatCidr(sup)}`} />
      {layout.free.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Free: <span className="font-mono">{layout.free.map(formatCidr).join(', ')}</span>
        </p>
      )}
    </div>
  )
}

/** Adds a network at the end of the plan, pinned where it lands (in the supernet, or in 10.0.0.0/8). */
function AddNetwork({ ctx }: { ctx: PlannerContext }) {
  const { layout } = ctx
  const azure = layout.rules === 'azure'
  const sup = layout.supernet
  const hasHub = layout.networks.some((n) => n.role === 'hub')
  const roles: NetworkRole[] =
    !azure && !sup ? ['network'] : sup ? ['spoke', ...(hasHub ? [] : ['hub' as const]), 'vnet'] : ['vnet', ...(hasHub ? [] : ['hub' as const]), 'spoke']
  // Follow the plan (spoke once there is a supernet) until the user picks a kind.
  const [chosen, setRole] = useState<NetworkRole>()
  const role = chosen && roles.includes(chosen) ? chosen : roles[0]!
  const from = sup && sup.version === 4 ? sup.prefix : 8
  const choices = Array.from({ length: (azure ? 29 : 30) - from + 1 }, (_, i) => from + i)
  const [chosenPrefix, setPrefix] = useState(azure ? 22 : 24)
  const prefix = choices.includes(chosenPrefix) ? chosenPrefix : choices.at(-1)!
  const label = { hub: 'Hub', spoke: 'Spoke', vnet: 'VNet', network: 'Network' }
  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3"
      onSubmit={(e) => {
        e.preventDefault()
        const name = role === 'hub' ? freeNetworkName(layout, 'vnet-hub', false) : freeNetworkName(layout, role === 'spoke' ? 'vnet-spoke' : 'vnet')
        ctx.apply(addNetwork(ctx.text, layout, { role, name, prefix }).text)
      }}
    >
      {roles.length > 1 && (
        <NativeSelect aria-label="Kind of network" className="h-8" value={role} onChange={(e) => setRole(e.target.value as NetworkRole)}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {label[r]}
            </option>
          ))}
        </NativeSelect>
      )}
      <NativeSelect aria-label="New network size" className="h-8" value={prefix} onChange={(e) => setPrefix(Number(e.target.value))}>
        {choices.map((p) => (
          <option key={p} value={p}>
            /{p}
          </option>
        ))}
      </NativeSelect>
      <Button type="submit" variant="outline" size="sm">
        <Plus />
        Add {label[role].toLowerCase()}
      </Button>
      <span className="text-sm text-muted-foreground">
        {sup ? `Taken from the supernet ${formatCidr(sup)}` : 'In the first free block of 10.0.0.0/8'}, and pinned there.
      </span>
    </form>
  )
}

function Checks({ ctx }: { ctx: PlannerContext }) {
  const issues = ctx.layout.allIssues
  if (!issues.length) return null
  return (
    <Section title="Checks">
      <ul className="space-y-1 text-sm">
        {issues.map((i, n) => (
          <li key={n} className="flex gap-3">
            {i.line !== undefined ? (
              <button
                type="button"
                className="w-14 shrink-0 text-left font-mono text-xs text-muted-foreground hover:text-foreground hover:underline"
                onClick={() => ctx.goToLine(i.line!)}
              >
                line {i.line + 1}
              </button>
            ) : (
              <span className="w-14 shrink-0" />
            )}
            <IssueList issues={[i]} className="text-sm" />
          </li>
        ))}
      </ul>
    </Section>
  )
}

function RuleNotes({ layout }: { layout: PlanLayout }) {
  const [all, setAll] = useUrlState('azure-rules', '')
  if (layout.rules !== 'azure') return null
  const present = [...new Set(layout.networks.flatMap((n) => n.subnets.map((s) => s.purpose)))].map(purposeById).filter((p) => p.notes.length > 0)
  const open = all === 'open'
  return (
    <Section
      title={open ? 'Azure subnet rules' : 'Rules for the special subnets in this plan'}
      actions={
        <Segmented
          aria-label="Which rules"
          value={open ? 'open' : ''}
          onChange={setAll}
          options={[
            { value: '', label: 'In this plan' },
            { value: 'open', label: 'All Azure subnets' },
          ]}
        />
      }
    >
      {open ? (
        <AllAzureRules />
      ) : present.length ? (
        <ul className="space-y-2 text-sm">
          {present.map((p) => (
            <li key={p.id}>
              <span className="font-medium">{p.label}:</span> {p.notes.join('; ')}.{' '}
              <a className="text-muted-foreground underline" href={p.source} target="_blank" rel="noreferrer">
                Microsoft docs
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <Muted>No special subnets in this plan yet. Give a subnet a purpose, such as gateway or bastion, to see its rules here.</Muted>
      )}
    </Section>
  )
}

type ExportKind = 'list' | 'cli' | 'bicep' | 'link'

function Exports({ layout }: { layout: PlanLayout }) {
  const azure = layout.rules === 'azure'
  const [chosen, setKind] = useState<ExportKind>(azure ? 'cli' : 'list')
  const kind = !azure && (chosen === 'cli' || chosen === 'bicep') ? 'list' : chosen
  const text = kind === 'cli' ? toAzureCli(layout) : kind === 'bicep' ? toBicep(layout) : kind === 'list' ? toList(layout) : window.location.href
  return (
    <Section
      title="Export"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<ExportKind>
            aria-label="Export format"
            value={kind}
            onChange={setKind}
            options={[
              ...(azure
                ? [
                    { value: 'cli' as const, label: 'Azure CLI' },
                    { value: 'bicep' as const, label: 'Bicep' },
                  ]
                : []),
              { value: 'list', label: 'List' },
              { value: 'link', label: 'Share link' },
            ]}
          />
          <CopyButton text={text} />
        </div>
      }
    >
      {layout.errors > 0 && kind !== 'link' && (
        <p className="text-sm text-amber-700 dark:text-amber-400">The plan still has errors; subnets that aren't placed are left out.</p>
      )}
      <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{text}</pre>
      {kind === 'link' && <Muted>The whole plan is in the link, as text; nothing is stored anywhere else.</Muted>}
    </Section>
  )
}

function SyntaxHelp() {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">How to write a plan</summary>
      <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1">
        {[
          ['10.0.0.0/24', 'a network; the lines after it are its subnets'],
          ['web 120', 'a subnet with room for 120 hosts'],
          ['web /26', 'a subnet of that size'],
          ['web 10.0.0.64/26', 'pinned at that address'],
          ['dns /28 dns-inbound', 'with a purpose, for the Azure checks'],
          ['split into 4', 'the network in equal parts (or split into /26)'],
          ['supernet 10.20.0.0/16', 'carve networks from this range'],
          ['avoid 10.0.0.0/16', 'ranges to keep free'],
          ['hub vnet-hub /22', 'networks: hub, spoke or vnet, a name, and addresses or a size'],
          ['# note', 'a comment'],
        ].map(([code, what]) => (
          <div key={code} className="contents">
            <dt className="font-mono text-xs leading-6">{code}</dt>
            <dd className="text-muted-foreground">{what}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-muted-foreground">
        Lines with only a size or host count are placed in order, so adding one never moves those above it. Ctrl+Space suggests what can go next.
      </p>
    </details>
  )
}

export default function NetworkPlanner() {
  const [text, setText] = useUrlState('plan', DEFAULT_EXAMPLE.text)
  const [rulesParam, setRules] = useUrlState('rules', DEFAULT_EXAMPLE.rules)
  const rules: PlanRules = rulesParam === 'azure' ? 'azure' : 'generic'
  const layout = useMemo(() => layoutPlan(text, rules), [text, rules])
  const editor = useRef<PlanEditorHandle>(null)
  const [cursorLine, setCursorLine] = useState<number>()
  const [hoverLine, setHoverLine] = useState<number>()
  const [params, setParams] = useSearchParams()
  const sizingOpen = params.has('sizing')
  const setSizing = (open: boolean) => {
    // From the address bar as it is now, so the plan the editor just wrote isn't put back.
    const p = new URLSearchParams(window.location.search)
    if (open) p.set('sizing', p.get('sizing') ?? WORKLOADS[0]!.id)
    else for (const k of SIZING_PARAMS) p.delete(k)
    setParams(p, { replace: true })
  }

  const ctx: PlannerContext = {
    text,
    layout,
    relayout: (t) => layoutPlan(t, rules),
    apply: (t) => (editor.current ? editor.current.setText(t) : setText(t)),
    activeLine: hoverLine ?? cursorLine,
    setHoverLine,
    goToLine: (line) => editor.current?.goToLine(line),
  }

  return (
    <ToolPage
      title="Network planner"
      description="Plan networks and their subnets: type sizes and host counts, or use the controls. Supernets, hub and spokes, Azure's subnet rules, and sizing for AKS and other Azure services when you want them. Everything stays in this page and its link."
    >
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<PlanRules>
          aria-label="Rules"
          value={rules}
          onChange={setRules}
          options={[
            { value: 'generic', label: 'Generic' },
            { value: 'azure', label: 'Azure' },
          ]}
        />
        <NativeSelect
          aria-label="Start from an example"
          className="h-9 w-48"
          value=""
          onChange={(e) => {
            const ex = PLAN_EXAMPLES.find((x) => x.id === e.target.value)
            if (!ex) return
            setRules(ex.rules)
            ctx.apply(ex.text)
          }}
        >
          <option value="">Start from…</option>
          {PLAN_EXAMPLES.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </NativeSelect>
        <div className="flex items-center gap-1">
          <Tip content="How big a subnet AKS and other Azure services need, then add those subnets to the plan">
            <Button type="button" variant={sizingOpen ? 'secondary' : 'outline'} size="sm" onClick={() => setSizing(!sizingOpen)} aria-pressed={sizingOpen}>
              <Gauge />
              Size for a workload
            </Button>
          </Tip>
          <Tip content="Write every address the planner chose into the plan, so nothing moves when lines above change">
            <Button type="button" variant="outline" size="sm" onClick={() => ctx.apply(pinAll(text, layout))} disabled={!hasUnpinned(layout)}>
              <Pin />
              Pin all
            </Button>
          </Tip>
          <Tip content="Place every subnet again, largest first, packed from the start of each network, and pin them">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => ctx.apply(repack(text, layout))}
              disabled={!layout.networks.some((n) => n.subnets.length > 1)}
            >
              <Wand2 />
              Repack
            </Button>
          </Tip>
        </div>
        <div className="ml-auto">
          <Status layout={layout} />
        </div>
      </div>

      {sizingOpen && (
        <WorkloadPanel
          ctx={ctx}
          onAdd={(t) => {
            setRules('azure')
            ctx.apply(t)
          }}
          onClose={() => setSizing(false)}
        />
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(20rem,28rem)_minmax(0,1fr)] 2xl:grid-cols-[minmax(24rem,32rem)_minmax(0,1fr)]">
        <div className="space-y-2 lg:sticky lg:top-6 lg:self-start">
          <div className="h-[min(22rem,55svh)] lg:h-[calc(100svh-16rem)]">
            <PlanEditor ref={editor} value={text} onChange={setText} issues={layout.allIssues} onCursorLine={setCursorLine} linkedLine={hoverLine} />
          </div>
          <SyntaxHelp />
        </div>

        <div className="min-w-0 space-y-5">
          <SupernetMap ctx={ctx} />
          {layout.networks.map((n, i) => (
            <NetworkCard key={n.line} net={n} index={i} ctx={ctx} />
          ))}
          {layout.networks.length === 0 && <Muted>Start with a network on the first line, e.g. 10.0.0.0/24, or pick an example above.</Muted>}
          <AddNetwork ctx={ctx} />
        </div>
      </div>

      <Checks ctx={ctx} />
      <RuleNotes layout={layout} />
      <Exports layout={layout} />
    </ToolPage>
  )
}
