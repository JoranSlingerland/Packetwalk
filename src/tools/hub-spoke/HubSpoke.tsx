import { Link } from 'react-router'
import { ExternalLink, Plus, Trash2 } from 'lucide-react'
import { AddressBar, type BarBlock } from '@/components/address-bar'
import { CopyButton } from '@/components/copy-button'
import { Muted, Section, ToolPage } from '@/components/tool-page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Tip } from '@/components/ui/tooltip'
import {
  designHubSpoke,
  designUsage,
  HUB_SUBNET_CHOICES,
  hubSubnetLabel,
  plannerHref,
  specFromParams,
  specToParams,
  toHubSpokeCli,
  type DesignedVnet,
  type HubSpokeSpec,
} from '@/core/azure/hub-spoke'
import { analyzePlan, type Issue } from '@/core/azure/vnet-plan'
import { purposeById } from '@/core/azure/subnet-rules'
import { formatCidr, sizeOf } from '@/core/ip'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'
import { PURPOSE_COLOR } from '../vnet/colors'

const EXAMPLE = specToParams({
  supernet: '10.20.0.0/16',
  hubName: 'vnet-hub-weu',
  hubPrefix: 22,
  hubSubnets: ['gateway', 'firewall', 'bastion', 'dns-inbound', 'dns-outbound'],
  spokes: [
    { name: 'vnet-spoke-prod', prefix: 20 },
    { name: 'vnet-spoke-test', prefix: 21 },
    { name: 'vnet-spoke-dev', prefix: 22 },
  ],
  onPrem: ['10.0.0.0/16', '192.168.0.0/16'],
})

const PREFIXES = Array.from({ length: 29 - 8 + 1 }, (_, i) => 8 + i)
const fmt = (n: bigint) => n.toLocaleString('en-US')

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

function SizeSelect({ id, value, onChange }: { id: string; value: number; onChange: (n: number) => void }) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {PREFIXES.map((p) => (
        <option key={p} value={p}>
          /{p} ({fmt(1n << BigInt(32 - p))})
        </option>
      ))}
    </NativeSelect>
  )
}

function VnetRow({ v }: { v: DesignedVnet }) {
  return (
    <tr className="border-b align-top last:border-b-0">
      <td className="py-2 pr-3">
        <span className={cn('mr-2 inline-block size-2.5 rounded-full', v.role === 'hub' ? 'bg-pair-blue' : 'bg-pair-green')} aria-hidden />
        <span className="font-mono">{v.name || '(no name)'}</span>
        <span className="ml-2 text-xs text-muted-foreground">{v.role}</span>
        <div className="mt-1 ml-4.5">
          <IssueList issues={v.issues} />
        </div>
      </td>
      <td className="py-2 pr-3 font-mono">{v.cidr ? formatCidr(v.cidr) : '—'}</td>
      <td className="py-2 pr-3 text-right font-mono">{v.cidr ? fmt(sizeOf(v.cidr)) : '—'}</td>
      <td className="py-2 text-right">
        {v.plan && (
          <Button asChild variant="ghost" size="sm">
            <Link to={plannerHref(v.plan)}>
              Open in planner
              <ExternalLink />
            </Link>
          </Button>
        )}
      </td>
    </tr>
  )
}

export default function HubSpoke() {
  const [supernet, setSupernet] = useUrlState('supernet', EXAMPLE.supernet)
  const [hub, setHub] = useUrlState('hub', EXAMPLE.hub)
  const [hubsubnets, setHubsubnets] = useUrlState('hubsubnets', EXAMPLE.hubsubnets)
  const [spokes, setSpokes] = useUrlState('spokes', EXAMPLE.spokes)
  const [onprem, setOnprem] = useUrlState('onprem', EXAMPLE.onprem)
  const spec = specFromParams({ supernet, hub, hubsubnets, spokes, onprem })
  const design = designHubSpoke(spec)
  const usage = designUsage(design)

  const save = (next: Partial<HubSpokeSpec>) => {
    const p = specToParams({ ...spec, ...next })
    if (p.hub !== hub) setHub(p.hub)
    if (p.hubsubnets !== hubsubnets) setHubsubnets(p.hubsubnets)
    if (p.spokes !== spokes) setSpokes(p.spokes)
  }
  const setSpoke = (i: number, patch: Partial<HubSpokeSpec['spokes'][number]>) =>
    save({ spokes: spec.spokes.map((s, n) => (n === i ? { ...s, ...patch } : s)) })
  const addSpoke = () => {
    const taken = new Set(spec.spokes.map((s) => s.name))
    let n = spec.spokes.length + 1
    while (taken.has(`vnet-spoke-${n}`)) n++
    save({ spokes: [...spec.spokes, { name: `vnet-spoke-${n}`, prefix: spec.spokes.at(-1)?.prefix ?? 22 }] })
  }

  const hubVnet = design.vnets[0]
  const supernetBlocks: BarBlock[] = [
    ...design.vnets.flatMap((v) =>
      v.cidr
        ? [
            {
              cidr: v.cidr,
              label: v.name,
              tip: (
                <>
                  <span className="font-medium">{v.name}</span> · {formatCidr(v.cidr)}
                  <br />
                  {v.role === 'hub' ? 'Hub' : 'Spoke'}, {fmt(sizeOf(v.cidr))} addresses
                </>
              ),
              className: cn(v.role === 'hub' ? 'bg-pair-blue/80' : 'bg-pair-green/80', 'font-medium text-white'),
              error: v.issues.some((i) => i.severity === 'error'),
            },
          ]
        : [],
    ),
    ...design.onPrem.flatMap((o) =>
      o.parsed && o.insideSupernet
        ? [{ cidr: o.parsed, label: 'on-prem', tip: <>On-prem range {o.text}: kept free</>, className: 'bg-muted-foreground/40 text-foreground' }]
        : [],
    ),
  ]
  const hubAnalysis = hubVnet?.plan && analyzePlan(hubVnet.plan)
  const hubBlocks: BarBlock[] = (hubAnalysis?.subnets ?? [])
    .filter((s) => s.parsed)
    .map((s) => ({
      cidr: s.parsed!,
      label: s.name,
      tip: (
        <>
          <span className="font-medium">{s.name}</span> · {formatCidr(s.parsed!)}
          <br />
          {purposeById(s.purpose).label}
        </>
      ),
      className: cn(PURPOSE_COLOR[s.purpose], 'font-medium text-white'),
    }))

  return (
    <ToolPage
      title="Hub-and-spoke designer"
      description="Carve a hub and its spokes out of one supernet, keeping clear of ranges used on-premises. Each VNet opens in the VNet planner for its subnets. Everything stays in this page and its link."
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="hs-supernet">Supernet</Label>
          <Input id="hs-supernet" className="w-48 font-mono" value={supernet} onChange={(e) => setSupernet(e.target.value)} spellCheck={false} />
        </div>
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="hs-onprem">On-prem and other ranges to avoid</Label>
          <Input
            id="hs-onprem"
            className="w-full font-mono sm:w-96"
            value={onprem}
            onChange={(e) => setOnprem(e.target.value)}
            placeholder="10.0.0.0/16, 192.168.0.0/16"
            spellCheck={false}
          />
        </div>
      </div>
      <IssueList issues={design.issues} />

      {design.supernet && (
        <Section
          title="Supernet"
          actions={
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">
                {fmt(usage.used)} of {fmt(usage.size)} addresses in VNets
              </span>
              {design.errors > 0 && (
                <Badge variant="destructive">
                  {design.errors} error{design.errors === 1 ? '' : 's'}
                </Badge>
              )}
              {design.warnings > 0 && (
                <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
                  {design.warnings} warning{design.warnings === 1 ? '' : 's'}
                </Badge>
              )}
              {design.errors === 0 && design.warnings === 0 && <Badge>All checks pass</Badge>}
            </div>
          }
        >
          <AddressBar range={design.supernet} blocks={supernetBlocks} label={`Address map of ${formatCidr(design.supernet)}`} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="py-1.5 pr-3 font-normal">VNet</th>
                  <th className="py-1.5 pr-3 font-normal">Address space</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Addresses</th>
                  <th className="py-1.5 font-normal">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {design.vnets.map((v, i) => (
                  <VnetRow key={i} v={v} />
                ))}
              </tbody>
            </table>
          </div>
          {design.free.length > 0 && (
            <Muted>
              Free: <span className="font-mono">{design.free.map(formatCidr).join(', ')}</span>
            </Muted>
          )}
        </Section>
      )}

      <Section title="Hub">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="hs-hub-name" className="text-xs text-muted-foreground">
              Name
            </Label>
            <Input id="hs-hub-name" className="w-56 font-mono" value={spec.hubName} onChange={(e) => save({ hubName: e.target.value })} spellCheck={false} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="hs-hub-size" className="text-xs text-muted-foreground">
              Size
            </Label>
            <SizeSelect id="hs-hub-size" value={spec.hubPrefix} onChange={(hubPrefix) => save({ hubPrefix })} />
          </div>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 text-xs text-muted-foreground">Shared services in the hub</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {HUB_SUBNET_CHOICES.map((id) => (
              <label key={id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--pair-blue)]"
                  checked={spec.hubSubnets.includes(id)}
                  onChange={(e) => save({ hubSubnets: e.target.checked ? [...spec.hubSubnets, id] : spec.hubSubnets.filter((x) => x !== id) })}
                />
                <span className={cn('size-2.5 rounded-full', PURPOSE_COLOR[id])} aria-hidden />
                <span className="font-mono">{hubSubnetLabel(id)}</span>
                <span className="text-xs text-muted-foreground">{purposeById(id).requiredName ? '' : purposeById(id).label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {hubVnet?.cidr && hubBlocks.length > 0 && <AddressBar range={hubVnet.cidr} blocks={hubBlocks} label={`Subnets of ${hubVnet.name}`} />}
      </Section>

      <Section
        title="Spokes"
        actions={
          <Button type="button" variant="outline" size="sm" onClick={addSpoke}>
            <Plus />
            Add spoke
          </Button>
        }
      >
        <ul className="space-y-2">
          {spec.spokes.map((s, i) => (
            <li key={i} className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor={`hs-spoke-${i}`} className="text-xs text-muted-foreground">
                  Name
                </Label>
                <Input
                  id={`hs-spoke-${i}`}
                  className="w-56 font-mono"
                  value={s.name}
                  onChange={(e) => setSpoke(i, { name: e.target.value })}
                  spellCheck={false}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`hs-spoke-size-${i}`} className="text-xs text-muted-foreground">
                  Size
                </Label>
                <SizeSelect id={`hs-spoke-size-${i}`} value={s.prefix} onChange={(prefix) => setSpoke(i, { prefix })} />
              </div>
              <Tip content="Remove this spoke">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => save({ spokes: spec.spokes.filter((_, n) => n !== i) })}
                  aria-label={`Remove ${s.name}`}
                >
                  <Trash2 />
                </Button>
              </Tip>
            </li>
          ))}
        </ul>
        {spec.spokes.length === 0 && <Muted>No spokes yet.</Muted>}
      </Section>

      <Section title="Azure CLI" actions={<CopyButton text={toHubSpokeCli(design)} />}>
        <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{toHubSpokeCli(design)}</pre>
        <Muted>Creates the VNets and the hub's subnets, then peers every spoke with the hub, with gateway transit when the hub has a gateway subnet.</Muted>
      </Section>
    </ToolPage>
  )
}
