import { Check, Plus } from 'lucide-react'
import { CopyButton } from '@/components/copy-button'
import { Muted, Section, ToolPage } from '@/components/tool-page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { planZones, PRIVATE_LINK_SERVICES, searchServices, zonesToCli, type PrivateLinkService } from '@/core/azure/private-dns-zones'
import { AZURE_RULES_SOURCES } from '@/core/azure/subnet-rules'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'

function ServiceRow({ s, picked, onToggle }: { s: PrivateLinkService; picked: boolean; onToggle: () => void }) {
  return (
    <li className={cn('flex flex-wrap items-start gap-x-4 gap-y-2 border-b py-3 last:border-b-0', picked && 'bg-pair-blue/5')}>
      <div className="min-w-56 flex-1 space-y-0.5">
        <div className="font-medium">{s.service}</div>
        <div className="font-mono text-xs text-muted-foreground">{s.resourceType}</div>
        <div className="text-xs text-muted-foreground">{s.category}</div>
      </div>
      <div className="w-44 space-y-0.5">
        <div className="text-xs text-muted-foreground">Sub-resource</div>
        {s.subresources.map((x) => (
          <div key={x} className="font-mono text-sm">
            {x}
          </div>
        ))}
      </div>
      <div className="min-w-72 flex-[2] space-y-0.5">
        <div className="text-xs text-muted-foreground">Private DNS zone</div>
        {s.zones.map((z) => (
          <div key={z} className="flex items-center gap-1 font-mono text-sm break-all">
            {z}
            <CopyButton text={z} />
          </div>
        ))}
        {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
      </div>
      <Button type="button" variant={picked ? 'default' : 'outline'} size="sm" onClick={onToggle} aria-pressed={picked}>
        {picked ? <Check /> : <Plus />}
        {picked ? 'Added' : 'Add'}
      </Button>
    </li>
  )
}

function CopyList({ title, items, help }: { title: string; items: string[]; help: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <CopyButton text={items.join('\n')} />
      </div>
      <Muted>{help}</Muted>
      <pre className="rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{items.join('\n')}</pre>
    </div>
  )
}

export default function PrivateEndpoints() {
  const [q, setQ] = useUrlState('q', '')
  const [pick, setPick] = useUrlState('pick', '')
  const [region, setRegion] = useUrlState('region', '')
  const [vnet, setVnet] = useUrlState('vnet', 'vnet-hub')

  const picked = new Set(pick.split(',').filter(Boolean))
  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPick([...next].join(','))
  }
  const matches = searchServices(q)
  const chosen = PRIVATE_LINK_SERVICES.filter((s) => picked.has(s.id))
  const plan = planZones(chosen, region)

  return (
    <ToolPage
      title="Private endpoint helper"
      description="The private DNS zone and sub-resource for each Azure service, from Microsoft's table for the public cloud. Add the services you use to get the zones to create, the names to forward from on-premises DNS, and the CLI to set it up."
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full space-y-2 sm:w-96">
          <Label htmlFor="pe-q">Find a service</Label>
          <Input id="pe-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="key vault, blob, openai, privatelink.database…" spellCheck={false} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="pe-region">Region (fills {'{regionName}'})</Label>
          <Input
            id="pe-region"
            className="w-40 font-mono"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="westeurope"
            spellCheck={false}
          />
        </div>
      </div>

      {chosen.length > 0 && (
        <Section
          title={`Your services (${chosen.length})`}
          actions={
            <Button type="button" variant="ghost" size="sm" onClick={() => setPick('')}>
              Clear
            </Button>
          }
        >
          <div className="flex flex-wrap gap-1.5">
            {chosen.map((s) => (
              <Button key={s.id} type="button" variant="outline" size="sm" onClick={() => toggle(s.id)} aria-label={`Remove ${s.service} ${s.subresources[0]}`}>
                {s.service} · <span className="font-mono">{s.subresources[0]}</span> ×
              </Button>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <CopyList title="Private DNS zones to create" items={plan.zones} help="Link each to the VNet your DNS resolves from (usually the hub)." />
            <CopyList
              title="Names to forward from on-premises"
              items={plan.forwarders}
              help="Conditional forwarders to Azure DNS, for example via a DNS Private Resolver inbound endpoint."
            />
          </div>
          {plan.placeholders.length > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Still to fill in by hand: {plan.placeholders.map((p) => `{${p}}`).join(', ')}
              {plan.placeholders.some((p) => p === 'regionName' || p === 'region') && ' (set the region above)'}.
            </p>
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1">
                <Label htmlFor="pe-vnet" className="text-xs text-muted-foreground">
                  Link to VNet
                </Label>
                <Input id="pe-vnet" className="w-56 font-mono" value={vnet} onChange={(e) => setVnet(e.target.value)} spellCheck={false} />
              </div>
              <CopyButton text={zonesToCli(plan, vnet)} />
            </div>
            <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{zonesToCli(plan, vnet)}</pre>
          </div>
        </Section>
      )}

      <Section title={q.trim() ? `${matches.length} of ${PRIVATE_LINK_SERVICES.length} services` : `All ${PRIVATE_LINK_SERVICES.length} services`}>
        <ul>
          {matches.map((s) => (
            <ServiceRow key={s.id} s={s} picked={picked.has(s.id)} onToggle={() => toggle(s.id)} />
          ))}
        </ul>
        {matches.length === 0 && <Muted>No service matches “{q}”.</Muted>}
        <Muted>
          Don&apos;t put records for different services in one zone, and if a zone also has to resolve resources without a private endpoint, turn on fallback to
          the internet on its VNet link.{' '}
          <a className="underline" href={AZURE_RULES_SOURCES.privateEndpointDns} target="_blank" rel="noreferrer">
            Microsoft docs
          </a>
        </Muted>
      </Section>
    </ToolPage>
  )
}
