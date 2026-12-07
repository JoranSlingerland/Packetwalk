import { useMemo, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { Muted, Section, ToolPage, ErrorText } from '@/components/tool-page'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { buildTopology, type Severity, type TopoEdge, type TopoNode } from '@/core/analyze/topology'
import { buildEstate, type Peering } from '@/core/checks'
import { useImports } from '@/lib/import-store'
import { cn } from '@/lib/utils'

const W = 196
const H = 66

const worst = (e: TopoEdge): Severity | undefined => (e.issues.some((i) => i.severity === 'error') ? 'error' : e.issues.length ? 'warning' : undefined)
const STROKE: Record<Severity | 'ok', string> = {
  error: 'var(--destructive)',
  warning: 'var(--color-amber-500)',
  ok: 'color-mix(in oklab, var(--muted-foreground) 70%, transparent)',
}
const KIND_TEXT: Record<TopoNode['kind'], string> = { vnet: 'VNet', external: 'VNet, not imported', 'vwan-hub': 'vWAN hub', site: 'On-prem' }

/** Activates on Enter or Space, like a button. */
const press = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    fn()
  }
}

function NodeBox({ n, selected, onSelect }: { n: TopoNode; selected: boolean; onSelect: () => void }) {
  const dashed = n.kind === 'external' || n.kind === 'site'
  const badges = [n.gateway && n.kind === 'vnet' ? 'gateway' : '', n.forwarders.length ? 'firewall / NVA' : ''].filter(Boolean).join(' · ')
  return (
    <g
      transform={`translate(${n.x - W / 2},${n.y - H / 2})`}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG has no button or group element
      role="button"
      tabIndex={0}
      aria-label={`${KIND_TEXT[n.kind]} ${n.name}`}
      aria-pressed={selected}
      className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-ring"
      onClick={onSelect}
      onKeyDown={press(onSelect)}
    >
      <rect
        width={W}
        height={H}
        rx={10}
        className={cn(n.kind === 'vwan-hub' ? 'fill-primary/10' : n.kind === 'site' ? 'fill-muted/60' : 'fill-card')}
        stroke={selected ? 'var(--ring)' : 'var(--border)'}
        strokeWidth={selected ? 2.5 : 1.25}
        strokeDasharray={dashed ? '5 4' : undefined}
      />
      <text x={12} y={21} className="fill-muted-foreground text-[10px] tracking-wide uppercase">
        {KIND_TEXT[n.kind]}
      </text>
      <text x={12} y={39} className="fill-foreground text-[13px] font-semibold">
        {n.name.length > 26 ? `${n.name.slice(0, 25)}…` : n.name}
      </text>
      <text x={12} y={56} className="fill-muted-foreground font-mono text-[10.5px]">
        {n.spaces[0] ?? ''}
        {n.spaces.length > 1 ? ` +${n.spaces.length - 1}` : ''}
      </text>
      {badges && (
        <text x={W - 10} y={21} textAnchor="end" className="fill-muted-foreground text-[10px]">
          {badges}
        </text>
      )}
    </g>
  )
}

function EdgeLine({ e, a, b, selected, onSelect }: { e: TopoEdge; a: TopoNode; b: TopoNode; selected: boolean; onSelect: () => void }) {
  const sev = worst(e)
  const label = `${e.kind === 'vpn' ? 'VPN' : 'Peering'} ${a.name} – ${b.name}${sev ? `, ${e.issues.length} ${e.issues.length === 1 ? 'problem' : 'problems'}` : ''}`
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  return (
    <g
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG has no button or group element
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      className="cursor-pointer outline-none"
      onClick={onSelect}
      onKeyDown={press(onSelect)}
    >
      {/* A wide invisible line makes the edge easy to hit. */}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={14} />
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={STROKE[sev ?? 'ok']}
        strokeWidth={selected ? 4 : sev ? 3 : 1.75}
        strokeDasharray={e.kind === 'vpn' ? '6 5' : !e.ab || !e.ba ? '2 4' : undefined}
      />
      {sev && (
        <g transform={`translate(${mx},${my})`}>
          <circle r={9} fill={STROKE[sev]} />
          <text textAnchor="middle" y={4} className="fill-white text-[11px] font-bold">
            {e.issues.length}
          </text>
        </g>
      )}
    </g>
  )
}

const yes = (v: boolean) => (v ? 'yes' : 'no')

/** One side of a peering: its flags, or why there are none. */
function Side({ node, p }: { node: TopoNode; p?: Peering }) {
  if (p || node.kind === 'vnet') return <Flags p={p} />
  return <span className="text-muted-foreground">{node.kind === 'vwan-hub' ? 'managed by Virtual WAN' : 'not imported'}</span>
}

function Flags({ p }: { p?: Peering }) {
  if (!p) return <span className="text-destructive">no peering</span>
  return (
    <span className="font-mono text-xs">
      {p.state || '?'}
      {p.syncLevel && p.syncLevel !== 'FullyInSync' && <span className="text-amber-700 dark:text-amber-400"> · {p.syncLevel}</span>}
      <span className="text-muted-foreground">
        {' '}
        · fwd {yes(p.allowForwardedTraffic)} · transit {yes(p.allowGatewayTransit)} · remote gw {yes(p.useRemoteGateways)}
      </span>
    </span>
  )
}

function Details({ node, edge, byId }: { node?: TopoNode; edge?: TopoEdge; byId: Map<string, TopoNode> }) {
  if (node)
    return (
      <div className="space-y-2 text-sm">
        <p className="font-semibold">
          {node.name} <span className="font-normal text-muted-foreground">({KIND_TEXT[node.kind]})</span>
        </p>
        <p className="font-mono text-xs break-all">{node.spaces.join(', ') || 'no address space known'}</p>
        {node.vnet && (
          <p className="text-muted-foreground">
            {node.vnet.subnets.length} {node.vnet.subnets.length === 1 ? 'subnet' : 'subnets'}
            {node.vnet.subnets.length > 0 && `: ${node.vnet.subnets.map((s) => s.name).join(', ')}`}. DNS:{' '}
            {node.vnet.dnsServers.length ? node.vnet.dnsServers.join(', ') : 'Azure-provided'}.
          </p>
        )}
        {node.gateway && node.kind === 'vnet' && <p>Has a VPN or ExpressRoute gateway.</p>}
        {node.forwarders.length > 0 && <p>Forwards traffic: {node.forwarders.join(', ')}.</p>}
        {node.kind === 'external' && (
          <p className="text-muted-foreground">Peered with, but not in the imports (another subscription or tenant, or not exported).</p>
        )}
      </div>
    )
  if (edge) {
    const a = byId.get(edge.a)!
    const b = byId.get(edge.b)!
    return (
      <div className="space-y-2 text-sm">
        <p className="font-semibold">
          {edge.kind === 'vpn' ? 'VPN connection' : 'Peering'}: {a.name} – {b.name}
        </p>
        {edge.kind === 'peering' && (
          <dl className="space-y-1">
            <div>
              <dt className="text-muted-foreground">{a.name}'s side</dt>
              <dd>
                <Side node={a} p={edge.ab} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{b.name}'s side</dt>
              <dd>
                <Side node={b} p={edge.ba} />
              </dd>
            </div>
          </dl>
        )}
        {edge.issues.length ? (
          <ul className="space-y-1">
            {edge.issues.map((i) => (
              <li key={i.text} className={i.severity === 'error' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'}>
                {i.text}
              </li>
            ))}
          </ul>
        ) : (
          edge.kind === 'peering' && <p className="text-pair-green">No problems in its flags.</p>
        )}
      </div>
    )
  }
  return <Muted>Select a network or a line to see its details. Tab moves through them too.</Muted>
}

export default function Topology() {
  const { files, loading, error } = useImports()
  const [selected, setSelected] = useState<string>()
  const estate = useMemo(() => buildEstate(files), [files])
  const topo = useMemo(() => buildTopology(estate), [estate])
  const byId = useMemo(() => new Map(topo.nodes.map((n) => [n.id, n])), [topo])
  const node = selected ? byId.get(selected) : undefined
  const edge = selected ? topo.edges.find((e) => e.id === selected) : undefined
  const peerings = topo.edges.filter((e) => e.kind === 'peering')
  const problems = peerings.filter((e) => e.issues.length)

  return (
    <ToolPage
      title="Topology"
      description="The imported VNets with their peerings, vWAN hubs and on-prem sites, laid out hub and spoke. A peering whose flags don't fit together is drawn in amber or red, with both sides' flags in the table below."
    >
      {error && <ErrorText>Could not read the browser database: {error}</ErrorText>}
      {!loading && !estate.imported.has('vnets') ? (
        <Muted>
          Needs the VNets results, and the peerings to draw lines. Bring them in on the{' '}
          <Link to="/imports" className="underline underline-offset-2 hover:text-foreground">
            Imports
          </Link>{' '}
          page, or load the sample estate there.
        </Muted>
      ) : (
        !loading && (
          <>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground" aria-hidden>
              <span>── peering</span>
              <span className="text-amber-700 dark:text-amber-400">━━ warning</span>
              <span className="text-destructive">━━ error</span>
              <span>· · · one side only</span>
              <span>- - - VPN</span>
              <span>dashed box: on-prem or not imported</span>
            </div>
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="overflow-auto rounded-lg border bg-card/30">
                <svg
                  viewBox={`0 0 ${topo.width} ${topo.height}`}
                  width={topo.width}
                  height={topo.height}
                  className="max-w-none"
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG has no button or group element
                  role="group"
                  aria-label="Network topology"
                >
                  {topo.edges.map((e) => (
                    <EdgeLine key={e.id} e={e} a={byId.get(e.a)!} b={byId.get(e.b)!} selected={selected === e.id} onSelect={() => setSelected(e.id)} />
                  ))}
                  {topo.nodes.map((n) => (
                    <NodeBox key={n.id} n={n} selected={selected === n.id} onSelect={() => setSelected(n.id)} />
                  ))}
                </svg>
              </div>
              <div className="rounded-lg border bg-card/40 p-4" aria-live="polite">
                <Details node={node} edge={edge} byId={byId} />
              </div>
            </div>
            {!estate.imported.has('peerings') && <Muted>No peerings imported: the networks are drawn without lines.</Muted>}
            {peerings.length > 0 && (
              <Section title={`Peerings: ${peerings.length}, ${problems.length ? `${problems.length} with problems` : 'no problems'}`}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Between</TableHead>
                      <TableHead>First side</TableHead>
                      <TableHead>Second side</TableHead>
                      <TableHead>Problems</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...problems, ...peerings.filter((e) => !e.issues.length)].map((e) => {
                      const a = byId.get(e.a)!
                      const b = byId.get(e.b)!
                      return (
                        <TableRow key={e.id} className={cn('cursor-pointer', selected === e.id && 'bg-muted/50')} onClick={() => setSelected(e.id)}>
                          <TableCell className="font-medium">
                            {a.name} – {b.name}
                          </TableCell>
                          <TableCell>
                            <Side node={a} p={e.ab} />
                          </TableCell>
                          <TableCell>
                            <Side node={b} p={e.ba} />
                          </TableCell>
                          <TableCell className="text-sm">
                            {e.issues.length ? (
                              e.issues.map((i) => (
                                <span key={i.text} className={cn('block', i.severity === 'error' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400')}>
                                  {i.text}
                                </span>
                              ))
                            ) : (
                              <span className="text-muted-foreground">none</span>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </Section>
            )}
          </>
        )
      )}
    </ToolPage>
  )
}
