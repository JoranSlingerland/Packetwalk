import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { NativeSelect } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { formatCidr, tryParseIp } from '@/core/ip'
import { lookupRoute, type RouteLookupResult } from '@/core/analyze/route-lookup'
import { parseRoutes, ROUTE_FORMAT_LABELS } from '@/core/parsers/detect'
import type { Route } from '@/core/model/route'
import sampleEffectiveRoutes from '../../../tests/corpus/azure-effective-routes/spoke2-vm01/input.csv?raw'
import sampleRouteTables from '../../../tests/corpus/arg-route-tables/hub-spoke-estate/input.json?raw'

const SAMPLE_SIMPLE = `# prefix  next hop    (ip route output works too)
0.0.0.0/0       10.100.1.4
10.101.0.0/16   VirtualAppliance 10.100.1.4
10.66.0.0/16    None
192.168.0.0/16  VirtualNetworkGateway`

const ALL = '__all__'

const NEXT_HOP_TEXT: Partial<Record<Route['nextHopType'], string>> = {
  VnetLocal: 'Virtual network',
  VNetPeering: 'VNet peering',
  VirtualNetworkGateway: 'Virtual network gateway',
  VirtualAppliance: 'Virtual appliance',
  VirtualNetworkServiceEndpoint: 'Service endpoint',
  None: 'None (drop)',
  Gateway: 'Next hop',
}

function nextHop(r: Route) {
  const type = NEXT_HOP_TEXT[r.nextHopType] ?? r.nextHopType
  if (r.nextHopType === 'Gateway') return r.nextHopIp ?? r.name ?? 'connected'
  return r.nextHopIp ? `${type} ${r.nextHopIp}` : type
}

const SOURCE_TEXT: Record<Route['source'], string> = { User: 'User', VirtualNetworkGateway: 'BGP', Default: 'Default', Unknown: '?' }

function ResultsTable({
  routes,
  destinations,
  udrOnly,
}: {
  routes: Route[]
  udrOnly: boolean
  destinations: { text: string; addr: NonNullable<ReturnType<typeof tryParseIp>> }[]
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Destination</TableHead>
          <TableHead>Matched route</TableHead>
          <TableHead>Next hop</TableHead>
          <TableHead>Source</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {destinations.map((d) => (
          <DestinationResult key={d.text} text={d.text} result={lookupRoute(routes, d.addr)} udrOnly={udrOnly} />
        ))}
      </TableBody>
    </Table>
  )
}

function DestinationResult({ text, result, udrOnly }: { text: string; result: RouteLookupResult; udrOnly: boolean }) {
  const [open, setOpen] = useState(false)
  const w = result.winner
  return (
    <>
      <TableRow className="border-b-0">
        <TableCell className="font-mono">{text}</TableCell>
        <TableCell className="font-mono">{w ? w.prefixText : '—'}</TableCell>
        <TableCell>
          {w ? nextHop(w) : udrOnly ? <span className="text-muted-foreground">no UDR match</span> : <span className="text-destructive">dropped</span>}
        </TableCell>
        <TableCell>{w && <Badge variant="outline">{SOURCE_TEXT[w.source]}</Badge>}</TableCell>
        <TableCell className="text-right">
          {result.candidates.length > (w ? 1 : 0) && (
            <Button variant="ghost" size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? 'Hide' : `Why (${result.candidates.length - (w ? 1 : 0)} lost)`}
            </Button>
          )}
        </TableCell>
      </TableRow>
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={5} className="pt-0 text-xs text-muted-foreground">
          {!w && udrOnly ? "No user-defined route matches, so Azure's system routes decide." : result.explanation}
          {open && (
            <ul className="mt-2 space-y-1">
              {result.candidates.slice(w ? 1 : 0).map((c, i) => (
                <li key={i}>
                  <span className="font-mono text-foreground">{c.route.prefixText}</span> {nextHop(c.route)} ({SOURCE_TEXT[c.route.source]}
                  {c.route.state === 'Invalid' ? ', invalid' : ''}) — {c.lostBecause}
                </li>
              ))}
            </ul>
          )}
        </TableCell>
      </TableRow>
    </>
  )
}

function RouteList({ routes }: { routes: Route[] }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">All {routes.length} routes</summary>
      <Table className="mt-2">
        <TableHeader>
          <TableRow>
            <TableHead>Prefix</TableHead>
            <TableHead>Next hop</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {routes.map((r, i) => (
            <TableRow key={i} className={r.state === 'Invalid' ? 'text-muted-foreground' : undefined}>
              <TableCell className="font-mono">{formatCidr(r.prefix)}</TableCell>
              <TableCell>{nextHop(r)}</TableCell>
              <TableCell>{SOURCE_TEXT[r.source]}</TableCell>
              <TableCell>{r.state}</TableCell>
              <TableCell>{r.name}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  )
}

export default function RouteLookup() {
  const [routesText, setRoutesText] = useState(sampleEffectiveRoutes)
  const [destText, setDestText] = useState('10.101.1.4\n192.168.10.20\n192.168.20.20\n10.66.3.3\n8.8.8.8\n2606:4700::1111')
  const [selected, setSelected] = useState(ALL)

  const parsed = parseRoutes(routesText)
  const sets = parsed.sets
  const shown = selected === ALL ? sets : sets.filter((s) => s.name === selected)

  const destinations: { text: string; addr: NonNullable<ReturnType<typeof tryParseIp>> }[] = []
  const badDestinations: string[] = []
  for (const line of destText.split(/[\s,;]+/).filter(Boolean)) {
    const addr = tryParseIp(line)
    if (addr) destinations.push({ text: line, addr })
    else badDestinations.push(line)
  }

  const loadFile = async (file: File | undefined) => {
    if (file) setRoutesText(await file.text())
  }

  return (
    <ToolPage
      title="Route lookup"
      description="Longest-prefix match across a route table. Paste Azure effective routes (portal CSV), route tables from Resource Graph, or a plain route list."
    >
      <div className="grid gap-8 lg:grid-cols-[1fr_16rem]">
        <Section
          title="Routes"
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setRoutesText(sampleEffectiveRoutes)}>
                Effective routes sample
              </Button>
              <Button variant="outline" size="sm" onClick={() => setRoutesText(sampleRouteTables)}>
                Route tables sample
              </Button>
              <Button variant="outline" size="sm" onClick={() => setRoutesText(SAMPLE_SIMPLE)}>
                Route list sample
              </Button>
            </div>
          }
        >
          <Textarea
            className="max-h-72 font-mono text-xs"
            rows={10}
            value={routesText}
            onChange={(e) => setRoutesText(e.target.value)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              void loadFile(e.dataTransfer.files[0])
            }}
            spellCheck={false}
            aria-label="Routes"
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Label htmlFor="file" className="font-normal text-muted-foreground">
              Or drop a file on the box, or
            </Label>
            <input id="file" type="file" accept=".csv,.json,.txt" className="text-sm" onChange={(e) => void loadFile(e.target.files?.[0])} />
          </div>
          <Muted>
            Read as: {ROUTE_FORMAT_LABELS[parsed.format]}, {sets.reduce((n, s) => n + s.routes.length, 0)} routes
            {sets.length > 1 ? ` in ${sets.length} tables` : ''}. Nothing leaves this browser.
          </Muted>
          {parsed.format === 'arg-route-tables' && (
            <Muted>Route tables hold user-defined routes only, not Azure's system routes. For the full picture, use a NIC's effective routes.</Muted>
          )}
          {parsed.warnings.map((w, i) => (
            <ErrorText key={i}>
              {w.row ? `Row ${w.row}: ` : ''}
              {w.message}
            </ErrorText>
          ))}
        </Section>

        <Section title="Destinations">
          <Textarea
            className="font-mono"
            rows={10}
            value={destText}
            onChange={(e) => setDestText(e.target.value)}
            spellCheck={false}
            aria-label="Destination addresses, one per line"
          />
          {badDestinations.map((b) => (
            <ErrorText key={b}>Not an address: {b}</ErrorText>
          ))}
        </Section>
      </div>

      {sets.length > 1 && (
        <div className="flex items-center gap-3">
          <Label htmlFor="table">Route table</Label>
          <NativeSelect id="table" value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value={ALL}>All tables</option>
            {sets.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

      {shown.map((set) => (
        <Section key={set.name} title={sets.length > 1 ? set.name : 'Results'}>
          {set.routes.length === 0 ? (
            <Muted>This table has no routes.</Muted>
          ) : (
            <ResultsTable routes={set.routes} destinations={destinations} udrOnly={parsed.format === 'arg-route-tables'} />
          )}
          <RouteList routes={set.routes} />
        </Section>
      ))}
    </ToolPage>
  )
}
