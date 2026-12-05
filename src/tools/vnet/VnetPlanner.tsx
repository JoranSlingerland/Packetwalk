import { useState } from 'react'
import { Plus, Trash2, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Badge } from '@/components/ui/badge'
import { Tip } from '@/components/ui/tooltip'
import { CopyButton } from '@/components/copy-button'
import { Segmented } from '@/components/segmented'
import { Muted, Section, ToolPage } from '@/components/tool-page'
import {
  analyzePlan,
  findPlace,
  newSubnet,
  planFromParams,
  planToParams,
  repack,
  toAzureCli,
  toBicep,
  type AnalyzedSubnet,
  type Issue,
  type SpaceUse,
  type VnetPlan,
} from '@/core/azure/vnet-plan'
import { purposeById, SUBNET_PURPOSES, type SubnetPurposeId } from '@/core/azure/subnet-rules'
import { formatCidr, formatIp, lastAddress, firstAddress, sizeOf, type Cidr } from '@/core/ip'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'

const EXAMPLE = planToParams({
  name: 'vnet-hub-weu',
  spaces: ['10.10.0.0/22'],
  subnets: [
    { name: 'GatewaySubnet', cidr: '10.10.0.0/27', purpose: 'gateway' },
    { name: 'AzureFirewallSubnet', cidr: '10.10.0.64/26', purpose: 'firewall' },
    { name: 'AzureBastionSubnet', cidr: '10.10.0.128/26', purpose: 'bastion' },
    { name: 'snet-dns-inbound', cidr: '10.10.1.0/28', purpose: 'dns-inbound' },
    { name: 'snet-dns-outbound', cidr: '10.10.1.16/28', purpose: 'dns-outbound' },
  ],
})

/** One colour per purpose, so the map and the table read together. */
const PURPOSE_COLOR: Record<SubnetPurposeId, string> = {
  workload: 'bg-pair-green/80',
  gateway: 'bg-pair-blue/80',
  firewall: 'bg-pair-orange/85',
  'firewall-management': 'bg-pair-orange/55',
  bastion: 'bg-pair-brown/80',
  'route-server': 'bg-sky-500/80',
  'app-gateway': 'bg-violet-500/75',
  'dns-inbound': 'bg-teal-500/75',
  'dns-outbound': 'bg-teal-500/50',
}

const PREFIXES = Array.from({ length: 29 - 8 + 1 }, (_, i) => 8 + i)

const fmt = (n: bigint) => n.toLocaleString('en-US')
const pct = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 10000n) / whole) / 100)

function IssueList({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) return null
  return (
    <ul className="space-y-0.5 text-xs">
      {issues.map((i, n) => (
        <li
          key={n}
          className={cn(
            i.severity === 'error' ? 'text-destructive' : i.severity === 'warning' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
          )}
        >
          {i.message}
        </li>
      ))}
    </ul>
  )
}

/** Overlapping subnets would draw on top of each other; the subnet list flags them, the bar skips repeats. */
function withoutOverlaps<T extends { cidr: Cidr }>(blocks: T[], start: bigint): T[] {
  const out: T[] = []
  let cursor = start
  for (const b of blocks) {
    if (b.cidr.network < cursor) continue
    out.push(b)
    cursor = b.cidr.network + sizeOf(b.cidr)
  }
  return out
}

/** The address space as one bar: subnets and free blocks to scale, in address order. */
function SpaceMap({ space, subnets }: { space: SpaceUse; subnets: AnalyzedSubnet[] }) {
  if (!space.parsed) return null
  const start = space.parsed.network
  type Block = { cidr: Cidr; subnet?: AnalyzedSubnet }
  const blocks: Block[] = [...space.subnets.map((i) => ({ cidr: subnets[i]!.parsed!, subnet: subnets[i] })), ...space.free.map((cidr) => ({ cidr }))].sort(
    (a, b) => (a.cidr.network < b.cidr.network ? -1 : a.cidr.network > b.cidr.network ? 1 : 0),
  )
  const shown = withoutOverlaps(blocks, start)
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-mono font-medium">{space.text}</span>
        <span className="text-muted-foreground">
          {fmt(space.used)} of {fmt(space.size)} addresses used ({pct(space.used, space.size)}%)
        </span>
      </div>
      <ol className="flex h-11 w-full overflow-hidden rounded-md border" aria-label={`Address map of ${space.text}`}>
        {shown.map((b) => {
          const share = pct(sizeOf(b.cidr), space.size)
          const text = formatCidr(b.cidr)
          return (
            <Tip
              key={text}
              content={
                b.subnet ? (
                  <>
                    <span className="font-medium">{b.subnet.name || '(no name)'}</span> · {text}
                    <br />
                    {purposeById(b.subnet.purpose).label}, {fmt(b.subnet.usable ?? 0n)} usable
                  </>
                ) : (
                  <>Free: {text}</>
                )
              }
            >
              <li
                aria-label={b.subnet ? `${b.subnet.name} ${text}` : `Free ${text}`}
                className={cn(
                  'flex min-w-1 items-center justify-center overflow-hidden border-r border-background px-1 text-[0.7rem] leading-tight whitespace-nowrap last:border-r-0',
                  b.subnet
                    ? cn(
                        PURPOSE_COLOR[b.subnet.purpose],
                        'font-medium text-white',
                        b.subnet.issues.some((i) => i.severity === 'error') && 'ring-2 ring-destructive ring-inset',
                      )
                    : 'bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-muted)_6px_8px)] text-muted-foreground',
                )}
                style={{ flexGrow: share, flexBasis: 0 }}
              >
                {share >= 7 && (b.subnet ? b.subnet.name : `/${b.cidr.prefix}`)}
              </li>
            </Tip>
          )
        })}
      </ol>
    </div>
  )
}

function SubnetRow({
  s,
  onChange,
  onRemove,
  onResize,
}: {
  s: AnalyzedSubnet
  onChange: (patch: Partial<AnalyzedSubnet>) => void
  onRemove: () => void
  onResize: (prefix: number) => void
}) {
  const purpose = purposeById(s.purpose)
  return (
    <li className="space-y-2 rounded-lg border border-l-[3px] p-3" style={{ borderLeftColor: 'var(--group)' }}>
      <div className="flex flex-wrap items-end gap-2">
        <span className={cn('mb-3 size-2.5 shrink-0 rounded-full', PURPOSE_COLOR[s.purpose])} aria-hidden />
        <div className="space-y-1">
          <Label htmlFor={`name-${s.index}`} className="text-xs text-muted-foreground">
            Name
          </Label>
          <Input
            id={`name-${s.index}`}
            className="w-56 font-mono"
            value={s.name}
            readOnly={!!purpose.requiredName && s.name === purpose.requiredName}
            onChange={(e) => onChange({ name: e.target.value })}
            spellCheck={false}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`purpose-${s.index}`} className="text-xs text-muted-foreground">
            Purpose
          </Label>
          <NativeSelect
            id={`purpose-${s.index}`}
            className="w-64"
            value={s.purpose}
            onChange={(e) => {
              const next = purposeById(e.target.value)
              onChange({ purpose: next.id, ...(next.requiredName ? { name: next.requiredName } : {}) })
            }}
          >
            {SUBNET_PURPOSES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`cidr-${s.index}`} className="text-xs text-muted-foreground">
            Prefix
          </Label>
          <Input id={`cidr-${s.index}`} className="w-40 font-mono" value={s.cidr} onChange={(e) => onChange({ cidr: e.target.value })} spellCheck={false} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`size-${s.index}`} className="text-xs text-muted-foreground">
            Size
          </Label>
          <Tip content="Pick a size to move the subnet to the best free block of that size">
            <NativeSelect id={`size-${s.index}`} value={s.prefix ?? ''} onChange={(e) => onResize(Number(e.target.value))}>
              {s.prefix === undefined && <option value="">—</option>}
              {PREFIXES.map((p) => (
                <option key={p} value={p}>
                  /{p}
                </option>
              ))}
            </NativeSelect>
          </Tip>
        </div>
        <div className="mb-2 min-w-36 text-sm">
          {s.parsed && s.usable !== undefined ? (
            <>
              <span className="font-mono">{fmt(s.usable)}</span> <span className="text-muted-foreground">usable</span>
              <span className="block font-mono text-xs text-muted-foreground">
                {formatIp({ version: 4, value: firstAddress(s.parsed).value + 4n })} – {formatIp({ version: 4, value: lastAddress(s.parsed).value - 1n })}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </div>
        <Tip content="Remove this subnet">
          <Button type="button" variant="ghost" size="icon" className="mb-0.5 ml-auto" onClick={onRemove} aria-label={`Remove ${s.name}`}>
            <Trash2 />
          </Button>
        </Tip>
      </div>
      <IssueList issues={s.issues} />
    </li>
  )
}

function AddSubnet({ plan, onAdd }: { plan: VnetPlan; onAdd: (purpose: SubnetPurposeId, prefix: number) => void }) {
  const [purposeId, setPurposeId] = useState<SubnetPurposeId>('workload')
  const purpose = purposeById(purposeId)
  const defaultPrefix = purpose.recommendedPrefix ?? (purpose.id === 'workload' ? 24 : purpose.minPrefix)
  const [prefix, setPrefix] = useState<number>(defaultPrefix)
  const taken = !!purpose.requiredName && plan.subnets.some((s) => s.name === purpose.requiredName)
  const where = findPlace(plan, prefix)
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-3">
      <div className="space-y-1">
        <Label htmlFor="add-purpose" className="text-xs text-muted-foreground">
          New subnet for
        </Label>
        <NativeSelect
          id="add-purpose"
          className="w-64"
          value={purposeId}
          onChange={(e) => {
            const p = purposeById(e.target.value)
            setPurposeId(p.id)
            setPrefix(p.recommendedPrefix ?? (p.id === 'workload' ? 24 : p.minPrefix))
          }}
        >
          {SUBNET_PURPOSES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1">
        <Label htmlFor="add-size" className="text-xs text-muted-foreground">
          Size
        </Label>
        <NativeSelect id="add-size" value={prefix} onChange={(e) => setPrefix(Number(e.target.value))}>
          {PREFIXES.filter((p) => p <= purpose.minPrefix && (purpose.maxPrefix === undefined || p >= purpose.maxPrefix)).map((p) => (
            <option key={p} value={p}>
              /{p}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button type="button" onClick={() => onAdd(purposeId, prefix)} disabled={taken}>
        <Plus />
        Add
      </Button>
      <span className="mb-2 text-sm text-muted-foreground">
        {taken ? `There is already a ${purpose.requiredName}.` : where ? `Goes in ${formatCidr(where)}.` : `No free /${prefix} left: it's added unplaced.`}
      </span>
    </div>
  )
}

type ExportKind = 'bicep' | 'cli' | 'link'

function Exports({ plan, errors }: { plan: VnetPlan; errors: number }) {
  const [kind, setKind] = useState<ExportKind>('bicep')
  const text = kind === 'bicep' ? toBicep(plan) : kind === 'cli' ? toAzureCli(plan) : window.location.href
  return (
    <Section
      title="Export"
      actions={
        <div className="flex items-center gap-2">
          <Segmented<ExportKind>
            aria-label="Export format"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'bicep', label: 'Bicep' },
              { value: 'cli', label: 'Azure CLI' },
              { value: 'link', label: 'Share link' },
            ]}
          />
          <CopyButton text={text} />
        </div>
      }
    >
      {errors > 0 && kind !== 'link' && <p className="text-sm text-amber-700 dark:text-amber-400">The plan still has errors; unplaced subnets are left out.</p>}
      <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{text}</pre>
      {kind === 'link' && <Muted>The whole plan is in the link; nothing is stored anywhere else.</Muted>}
    </Section>
  )
}

export default function VnetPlanner() {
  const [name, setName] = useUrlState('name', EXAMPLE.name)
  const [spaces, setSpaces] = useUrlState('spaces', EXAMPLE.spaces)
  const [subnetsParam, setSubnetsParam] = useUrlState('subnets', EXAMPLE.subnets)
  const plan = planFromParams({ name, spaces, subnets: subnetsParam })
  const analysis = analyzePlan(plan)

  const setSubnets = (subnets: VnetPlan['subnets']) => setSubnetsParam(planToParams({ ...plan, subnets }).subnets)
  const update = (i: number, patch: Partial<VnetPlan['subnets'][number]>) => setSubnets(plan.subnets.map((s, n) => (n === i ? { ...s, ...patch } : s)))
  const resize = (i: number, prefix: number) => {
    const place = findPlace(plan, prefix, i)
    update(i, { cidr: place ? formatCidr(place) : `/${prefix}` })
  }

  const present = [...new Set(plan.subnets.map((s) => s.purpose))].map(purposeById).filter((p) => p.notes.length > 0)
  const totalSize = analysis.spaces.reduce((n, s) => n + s.size, 0n)
  const totalUsed = analysis.spaces.reduce((n, s) => n + s.used, 0n)

  return (
    <ToolPage
      title="VNet planner"
      description="Lay out a virtual network: address spaces, subnets and the gaps between them. Special subnets (gateway, firewall, Bastion, Route Server, DNS resolver) are checked against Microsoft's naming and size rules. Everything stays in this page and its link."
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="vnet-name">VNet name</Label>
          <Input id="vnet-name" className="w-64 font-mono" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} />
        </div>
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="vnet-spaces">Address spaces</Label>
          <Input
            id="vnet-spaces"
            className="w-full font-mono sm:w-96"
            value={spaces}
            onChange={(e) => setSpaces(e.target.value)}
            placeholder="10.0.0.0/16, 10.1.0.0/24"
            spellCheck={false}
          />
        </div>
      </div>
      <IssueList issues={[...analysis.issues, ...analysis.spaces.flatMap((s) => s.issues.map((i) => ({ ...i, message: `${s.text}: ${i.message}` })))]} />

      <Section
        title="Address map"
        actions={
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              {plan.subnets.length} subnet{plan.subnets.length === 1 ? '' : 's'}, {fmt(totalUsed)} of {fmt(totalSize)} addresses used
            </span>
            {analysis.errors > 0 && (
              <Badge variant="destructive">
                {analysis.errors} error{analysis.errors === 1 ? '' : 's'}
              </Badge>
            )}
            {analysis.warnings > 0 && (
              <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
                {analysis.warnings} warning{analysis.warnings === 1 ? '' : 's'}
              </Badge>
            )}
            {analysis.errors === 0 && analysis.warnings === 0 && <Badge>All checks pass</Badge>}
          </div>
        }
      >
        <div className="space-y-4">
          {analysis.spaces.map((s) => (
            <SpaceMap key={s.index} space={s} subnets={analysis.subnets} />
          ))}
        </div>
      </Section>

      <Section
        title="Subnets"
        actions={
          <Tip content="Place every subnet again, largest first, packed from the start of the address space without gaps">
            <Button type="button" variant="outline" size="sm" onClick={() => setSubnets(repack(plan).subnets)} disabled={plan.subnets.length === 0}>
              <Wand2 />
              Repack
            </Button>
          </Tip>
        }
      >
        <ul className="space-y-2">
          {analysis.subnets.map((s) => (
            <SubnetRow
              key={s.index}
              s={s}
              onChange={(patch) => update(s.index, patch)}
              onResize={(prefix) => resize(s.index, prefix)}
              onRemove={() => setSubnets(plan.subnets.filter((_, n) => n !== s.index))}
            />
          ))}
        </ul>
        <AddSubnet plan={plan} onAdd={(purpose, prefix) => setSubnets([...plan.subnets, newSubnet(plan, purpose, prefix)])} />
      </Section>

      {analysis.spaces.some((s) => s.free.length > 0) && (
        <Section title="Free space">
          <p className="font-mono text-sm leading-relaxed">
            {analysis.spaces
              .flatMap((s) => s.free)
              .map(formatCidr)
              .join(', ')}
          </p>
        </Section>
      )}

      {present.length > 0 && (
        <Section title="Rules for the special subnets in this plan">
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
        </Section>
      )}

      <Exports plan={plan} errors={analysis.errors} />
    </ToolPage>
  )
}
