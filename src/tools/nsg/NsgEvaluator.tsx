import { useMemo } from 'react'
import { Link } from 'react-router'
import { CheckCircle2, CircleHelp, XCircle } from 'lucide-react'
import { Segmented } from '@/components/segmented'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { evaluateFlow, type Endpoint, type Flow, type NsgPass, type Protocol, type TagResolver } from '@/core/analyze/nsg-eval'
import { serviceTagData } from '@/core/azure/service-tags'
import { buildEstate } from '@/core/checks'
import type { Cidr } from '@/core/ip'
import { useImports } from '@/lib/import-store'
import { useStoredServiceTags } from '@/lib/service-tag-store'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'
import { QUERIES } from '../queries/library'

/** Imports the evaluator can't work without, and ones that make it more complete. */
const NEEDS = ['nsgs', 'vnets', 'nics']
const USES = ['peerings', 'hybrid', 'route-tables']
const titleOf = (id: string) => QUERIES.find((q) => q.id === id)?.title ?? id

function where(ep: Endpoint | undefined) {
  if (!ep) return '?'
  if (ep.nic) return `${ep.nic.name} in ${ep.subnet?.name ?? '?'} of ${ep.vnet?.name ?? '?'}`
  if (ep.subnet) return `subnet ${ep.subnet.name} of ${ep.vnet?.name}`
  if (ep.vnet) return `${ep.vnet.name}, in no subnet`
  return 'outside the imported VNets'
}

function PassCard({ pass, deciding }: { pass: NsgPass; deciding: boolean }) {
  const allowed = pass.decided?.access === 'Allow'
  return (
    <article className={cn('min-w-0 space-y-2 rounded-lg border bg-card/40 p-4', deciding && 'border-destructive/60')} aria-label={pass.nsg.name}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">
          <span className="font-normal text-muted-foreground">{pass.direction} · </span>
          {pass.nsg.name}
          <span className="font-normal text-muted-foreground"> on {pass.at}</span>
        </h3>
        <span className={cn('text-sm', pass.undetermined ? 'text-muted-foreground' : allowed ? 'text-pair-green' : 'text-destructive')}>
          {pass.undetermined
            ? "Can't tell"
            : pass.decided
              ? `${pass.decided.access === 'Allow' ? 'Allowed' : 'Denied'} by ${pass.decided.name}`
              : 'No rule matched'}
        </span>
      </header>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16 text-right">Priority</TableHead>
            <TableHead>Rule</TableHead>
            <TableHead>Action</TableHead>
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pass.checked.map((c) => (
            <TableRow key={`${c.rule.name}-${c.rule.priority}`} className={cn(c.outcome === 'match' && 'bg-muted/50 font-medium')}>
              <TableCell className="text-right font-mono">{c.rule.priority}</TableCell>
              <TableCell className="font-mono text-xs">
                {c.rule.name}
                {c.rule.isDefault && <span className="ml-1.5 font-sans text-muted-foreground">(default)</span>}
              </TableCell>
              <TableCell>{c.rule.access}</TableCell>
              <TableCell className={cn('text-sm', c.outcome !== 'match' && 'text-muted-foreground')}>
                {c.outcome === 'match' ? 'Matches: decides' : c.outcome === 'unknown' ? `Can't tell: ${c.reason}` : c.reason}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </article>
  )
}

export default function NsgEvaluator() {
  const { files, loading, error } = useImports()
  const { stored } = useStoredServiceTags()
  const [source, setSource] = useUrlState('from', '')
  const [destination, setDestination] = useUrlState('to', '')
  const [protocol, setProtocol] = useUrlState('proto', 'Tcp')
  const [port, setPort] = useUrlState('port', '443')

  const estate = useMemo(() => buildEstate(files), [files])
  const tags = useMemo<TagResolver | undefined>(() => {
    if (!stored) return undefined
    const byName = new Map<string, Cidr[]>(serviceTagData(stored.file).tags.map((t) => [t.name.toLowerCase(), t.prefixes]))
    return (name) => byName.get(name.toLowerCase())
  }, [stored])
  const missing = NEEDS.filter((q) => !estate.imported.has(q))
  const notCovered = USES.filter((q) => !estate.imported.has(q))
  const known = useMemo(() => [...new Map(estate.nics.map((n) => [n.ip, n.nic])).entries()], [estate])

  const portNumber = Number(port)
  const portOk = protocol === 'Icmp' || (/^\d+$/.test(port.trim()) && portNumber >= 0 && portNumber <= 65535)
  const ready = !missing.length && !!source.trim() && !!destination.trim() && portOk
  const result = useMemo(() => {
    if (!ready) return undefined
    const flow: Flow = { source, destination, protocol: protocol as Protocol, port: portNumber }
    return evaluateFlow(estate, flow, tags)
  }, [ready, estate, source, destination, protocol, portNumber, tags])
  const v = result?.verdict

  return (
    <ToolPage
      title="NSG flow check"
      description="Which NSG rule decides a flow between two addresses, from the imported config: the NSGs on the way out of the source (NIC, then subnet) and on the way in at the destination (subnet, then NIC), each rule by priority, with the reason each earlier rule didn't match. Firewalls and NVAs in between are not part of it."
    >
      {error && <ErrorText>Could not read the browser database: {error}</ErrorText>}
      {!loading && missing.length > 0 && (
        <Muted>
          Needs the{' '}
          {missing.map((q, i) => (
            <span key={q}>
              {i > 0 && ', '}
              {titleOf(q)}
            </span>
          ))}{' '}
          results. Bring them in on the{' '}
          <Link to="/imports" className="underline underline-offset-2 hover:text-foreground">
            Imported data
          </Link>{' '}
          page, or load the sample estate there.
        </Muted>
      )}
      {!loading && !missing.length && (
        <>
          <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="nsg-from">Source</Label>
              <Input
                id="nsg-from"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="10.102.1.4"
                list="nsg-known"
                className="font-mono"
                spellCheck={false}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nsg-to">Destination</Label>
              <Input
                id="nsg-to"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="10.101.1.4"
                list="nsg-known"
                className="font-mono"
                spellCheck={false}
              />
            </div>
            <datalist id="nsg-known">
              {known.map(([ip, nic]) => (
                <option key={ip} value={ip}>
                  {nic}
                </option>
              ))}
            </datalist>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <Segmented<Protocol>
              aria-label="Protocol"
              value={protocol as Protocol}
              onChange={setProtocol}
              options={[
                { value: 'Tcp', label: 'TCP' },
                { value: 'Udp', label: 'UDP' },
                { value: 'Icmp', label: 'ICMP' },
                { value: 'Any', label: 'Any' },
              ]}
            />
            {protocol !== 'Icmp' && (
              <div className="space-y-1.5">
                <Label htmlFor="nsg-port">Destination port</Label>
                <Input id="nsg-port" value={port} onChange={(e) => setPort(e.target.value)} className="w-28 font-mono" inputMode="numeric" />
              </div>
            )}
          </div>
          {!portOk && <ErrorText>The port is a number from 0 to 65535.</ErrorText>}
          <Muted>
            {tags
              ? 'Service tags in rules are resolved with the list loaded on '
              : 'Rules with service tags other than VirtualNetwork, Internet and AzureLoadBalancer need the list from '}
            <Link to="/service-tags" className="underline underline-offset-2 hover:text-foreground">
              Service tags
            </Link>
            .{notCovered.length > 0 && ` Without ${notCovered.map(titleOf).join(', ')}, VirtualNetwork covers less than it does in Azure.`}
          </Muted>

          {result && v && (
            <>
              {v.kind === 'error' ? (
                <ErrorText>{v.message}</ErrorText>
              ) : (
                <div
                  className={cn(
                    'flex items-start gap-3 rounded-lg border p-4',
                    v.kind === 'allowed' ? 'border-pair-green/50' : v.kind === 'denied' ? 'border-destructive/50' : 'border-amber-500/50',
                  )}
                  aria-live="polite"
                >
                  {v.kind === 'allowed' ? (
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-pair-green" aria-hidden />
                  ) : v.kind === 'denied' ? (
                    <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
                  ) : (
                    <CircleHelp className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
                  )}
                  <div className="space-y-1 text-sm">
                    <p className="font-semibold">
                      {v.kind === 'allowed'
                        ? v.passes.length
                          ? `Allowed by every NSG on the way (${v.passes.length})`
                          : 'No NSG on the way'
                        : v.kind === 'denied'
                          ? v.by.decided
                            ? `Denied by ${v.by.nsg.name}, rule ${v.by.decided.name} (${v.by.decided.priority})`
                            : `Denied by ${v.by.nsg.name}: no rule matched`
                          : "Can't tell from the imports"}
                    </p>
                    {v.kind === 'unknown' && <p>{v.why}</p>}
                    <p className="text-muted-foreground">
                      From {where(result.source)} to {where(result.destination)}.
                    </p>
                  </div>
                </div>
              )}
              {result.notes.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
                  {result.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
              {'passes' in v && v.passes.length > 0 && (
                <Section title="NSGs on the way, in the order Azure checks them">
                  <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 2xl:grid-cols-2">
                    {v.passes.map((p) => (
                      <PassCard key={`${p.direction}-${p.nsg.id}`} pass={p} deciding={v.kind === 'denied' && v.by === p} />
                    ))}
                  </div>
                </Section>
              )}
            </>
          )}
        </>
      )}
    </ToolPage>
  )
}
