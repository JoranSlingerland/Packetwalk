import { memo, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { Link } from 'react-router'
import { Maximize, Minus, Plus } from 'lucide-react'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { buildTopology, type Severity, type TopoEdge, type TopoNode } from '@/core/analyze/topology'
import { buildEstate, type Peering } from '@/core/checks'
import { useImports } from '@/lib/import-store'
import { cn } from '@/lib/utils'

const KIND_TEXT: Record<TopoNode['kind'], string> = {
  vnet: 'VNet',
  external: 'VNet, not imported',
  'vwan-hub': 'vWAN hub',
  site: 'On-prem',
  merged: 'Merged spokes',
}
const shortSub = (id = '') => (id.length > 13 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id || 'unknown')
const EDGE_TEXT: Record<TopoEdge['kind'], string> = { peering: 'Peering', vwan: 'vWAN connection', vpn: 'VPN connection', wan: 'Virtual WAN' }
/** Below this zoom, box labels are too small to read and are left out. */
const LABEL_ZOOM = 0.42
/** More cross lines than this, and only those with problems or at the selection are drawn. */
const MAX_CROSS = 150

const worst = (e: TopoEdge): Severity | undefined => (e.issues.some((i) => i.severity === 'error') ? 'error' : e.issues.length ? 'warning' : undefined)
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

interface View {
  x: number
  y: number
  w: number
  h: number
}

const NodeBox = memo(function NodeBox({ n, dim, labels, spokes }: { n: TopoNode; dim: boolean; labels: boolean; spokes: number }) {
  const hub = n.role === 'hub'
  const vwan = n.kind === 'vwan-hub'
  const merged = n.kind === 'merged'
  const badges = [n.gateway && n.kind === 'vnet' ? 'gateway' : '', n.forwarders.length ? (vwan ? 'secured' : 'firewall / NVA') : ''].filter(Boolean).join(' · ')
  return (
    <g
      transform={`translate(${n.x},${n.y})`}
      data-id={n.id}
      // <button> isn't valid inside SVG: a role, tabIndex and key handling (on the SVG) stand in for it.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG has no button element
      role="button"
      tabIndex={0}
      aria-label={`${KIND_TEXT[n.kind]} ${n.name}${n.problems ? `, ${plural(n.problems, 'link')} with problems` : ''}`}
      className={cn('cursor-pointer outline-none focus-visible:[&>rect]:stroke-ring', dim && 'opacity-20')}
    >
      {/* A merged box is drawn as a small stack, to read as more than one network. */}
      {merged && [6, 3].map((d) => <rect key={d} x={d} y={-d} width={n.w} height={n.h} rx={8} className="fill-card stroke-border" strokeWidth={1.25} />)}
      <rect
        width={n.w}
        height={n.h}
        rx={hub ? 12 : 8}
        className={cn(
          vwan ? 'fill-sky-500/10' : n.kind === 'site' ? 'fill-muted' : 'fill-card',
          // A hub isn't coloured by its spokes' problems: with hundreds of spokes it always would be.
          vwan
            ? 'stroke-sky-500'
            : hub
              ? 'stroke-foreground/50'
              : n.status === 'error'
                ? 'stroke-destructive'
                : n.status === 'warning'
                  ? 'stroke-amber-500'
                  : 'stroke-border',
        )}
        strokeWidth={hub || n.status ? 2 : 1.25}
        strokeDasharray={n.kind === 'external' || n.kind === 'site' ? '5 4' : undefined}
      />
      {labels && (
        <>
          <text x={10} y={hub ? 20 : 16} className="fill-muted-foreground text-[10px] tracking-wide uppercase">
            {hub ? `${KIND_TEXT[n.kind]} · ${plural(spokes, 'spoke')}` : merged ? plural(n.members?.length ?? 0, 'healthy spoke') : KIND_TEXT[n.kind]}
          </text>
          <text x={10} y={hub ? 41 : 32} className={cn('fill-foreground font-semibold', hub ? 'text-[15px]' : 'text-[12.5px]')}>
            {merged ? `subscription ${shortSub(n.subscription)}` : n.name.length > 24 ? `${n.name.slice(0, 23)}…` : n.name}
          </text>
          <text x={10} y={hub ? 60 : 45} className="fill-muted-foreground font-mono text-[10.5px]">
            {merged ? `in ${n.cover ?? '?'}` : (n.spaces[0] ?? '')}
            {!merged && n.spaces.length > 1 ? ` +${n.spaces.length - 1}` : ''}
          </text>
          {hub && badges && (
            <text x={n.w - 10} y={20} textAnchor="end" className="fill-muted-foreground text-[10px]">
              {badges}
            </text>
          )}
        </>
      )}
      {n.problems > 0 && !hub && (
        <g transform={`translate(${n.w - 4},4)`}>
          <circle r={9} className={n.status === 'error' ? 'fill-destructive' : 'fill-amber-500'} />
          <text textAnchor="middle" y={4} className="fill-white text-[11px] font-bold">
            {n.problems}
          </text>
        </g>
      )}
    </g>
  )
})

const EdgeLine = memo(function EdgeLine({ e, dim }: { e: TopoEdge; dim: boolean }) {
  const sev = worst(e)
  const oneSided = (e.kind === 'peering' && (!e.ab || !e.ba)) || undefined
  const tone =
    sev === 'error'
      ? 'stroke-destructive'
      : sev === 'warning'
        ? 'stroke-amber-500'
        : e.kind === 'vwan' || e.kind === 'wan'
          ? 'stroke-sky-500'
          : 'stroke-muted-foreground'
  // Lines that matter on their own can be picked; the shared buses of healthy spokes can't, as they overlap.
  const pickable = !!sev || e.cross || e.kind === 'wan'
  return (
    <g data-id={pickable ? e.id : undefined} className={cn(pickable && 'cursor-pointer', dim && 'opacity-15')}>
      {pickable && <path d={e.path} fill="none" stroke="transparent" strokeWidth={12} />}
      <path
        d={e.path}
        fill="none"
        className={cn(tone, !sev && (e.kind === 'peering' || e.kind === 'vpn') && 'opacity-60')}
        strokeWidth={sev ? 2.75 : e.kind === 'wan' ? 3 : e.kind === 'vwan' ? 1.75 : 1.25}
        strokeDasharray={e.kind === 'vpn' ? '6 5' : e.kind === 'wan' ? '10 6' : oneSided && sev ? '3 4' : undefined}
        strokeLinejoin="round"
      />
    </g>
  )
})

const yes = (v: boolean) => (v ? 'yes' : 'no')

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

/** One side of a peering: its flags, or why there are none. */
function Side({ node, p }: { node: TopoNode; p?: Peering }) {
  if (p || node.kind === 'vnet') return <Flags p={p} />
  return <span className="text-muted-foreground">{node.kind === 'vwan-hub' ? 'managed by Virtual WAN' : 'not imported'}</span>
}

function Issues({ e }: { e: TopoEdge }) {
  return (
    <>
      {e.issues.map((i) => (
        <span key={i.text} className={cn('block', i.severity === 'error' ? 'text-destructive' : 'text-amber-700 dark:text-amber-400')}>
          {i.text}
        </span>
      ))}
    </>
  )
}

function Details({
  node,
  edge,
  byId,
  links,
  spokes,
  onSelect,
  expanded,
  onExpand,
}: {
  node?: TopoNode
  edge?: TopoEdge
  byId: Map<string, TopoNode>
  links: Map<string, TopoEdge[]>
  spokes: Map<string, number>
  onSelect: (id: string) => void
  expanded: ReadonlySet<string>
  onExpand: (hub: string, expand: boolean) => void
}) {
  const expandButton = (hub: string) => (
    <Button variant="outline" size="sm" onClick={() => onExpand(hub, true)}>
      Show every spoke of {byId.get(hub)?.name}
    </Button>
  )
  if (node?.kind === 'merged') {
    const members = (node.members ?? []).map((id) => byId.get(id)!).filter(Boolean)
    return (
      <div className="space-y-2 text-sm">
        <p className="font-semibold">{plural(members.length, 'healthy spoke')}</p>
        <p>
          In subscription <span className="font-mono text-xs">{node.subscription || 'unknown'}</span>, each peered only with {byId.get(node.group)?.name}, with
          nothing wrong in its flags. Merged into one box to keep the drawing light.
        </p>
        <p>
          All within <span className="font-mono text-xs">{node.cover}</span>; exactly:{' '}
          <span className="font-mono text-xs break-all">{node.spaces.join(', ')}</span>
        </p>
        {expandButton(node.group)}
        <ul className="space-y-0.5 border-t pt-2">
          {members.slice(0, 40).map((m) => (
            <li key={m.id}>
              <button type="button" className="text-left font-mono text-xs underline-offset-2 hover:underline" onClick={() => onSelect(m.id)}>
                {m.name}
              </button>
              <span className="ml-2 font-mono text-xs text-muted-foreground">{m.spaces[0]}</span>
            </li>
          ))}
          {members.length > 40 && <li className="text-muted-foreground">and {plural(members.length - 40, 'more')}</li>}
        </ul>
      </div>
    )
  }
  if (node) {
    const mine = links.get(node.id) ?? []
    const bad = mine.filter((e) => e.issues.length)
    const shown = node.role === 'hub' ? bad.slice(0, 25) : mine
    return (
      <div className="space-y-2 text-sm">
        <p className="font-semibold">
          {node.name} <span className="font-normal text-muted-foreground">({KIND_TEXT[node.kind]})</span>
        </p>
        <p className="font-mono text-xs break-all">{node.spaces.join(', ') || 'no address space known'}</p>
        {node.role === 'hub' && (
          <p>
            Hub of {plural(spokes.get(node.id) ?? 0, 'spoke')}
            {bad.length > 0 && <span className="text-amber-700 dark:text-amber-400">, {plural(bad.length, 'link')} with problems</span>}.
          </p>
        )}
        {node.wan && <p>In Virtual WAN {node.wan}.</p>}
        {node.mergedInto && (
          <div className="space-y-2 rounded-md bg-muted/50 p-2">
            <p>Drawn in a merged box with the other healthy spokes of its subscription.</p>
            {expandButton(node.group)}
          </div>
        )}
        {node.role === 'hub' &&
          (expanded.has(node.id) ? (
            <Button variant="outline" size="sm" onClick={() => onExpand(node.id, false)}>
              Merge its healthy spokes again
            </Button>
          ) : (
            (links.get(node.id) ?? []).some((e) => e.merged) && expandButton(node.id)
          ))}
        {node.vnet && (
          <p className="text-muted-foreground">
            {plural(node.vnet.subnets.length, 'subnet')}
            {node.vnet.subnets.length > 0 && node.vnet.subnets.length <= 12 && `: ${node.vnet.subnets.map((s) => s.name).join(', ')}`}. DNS:{' '}
            {node.vnet.dnsServers.length ? node.vnet.dnsServers.join(', ') : 'Azure-provided'}.
          </p>
        )}
        {node.gateway && node.kind === 'vnet' && <p>Has a VPN or ExpressRoute gateway.</p>}
        {node.forwarders.length > 0 && <p>Forwards traffic: {node.forwarders.join(', ')}.</p>}
        {node.kind === 'external' && (
          <p className="text-muted-foreground">Peered with, but not in the imports (another subscription or tenant, or not exported).</p>
        )}
        {shown.length > 0 && (
          <ul className="space-y-1 border-t pt-2">
            {shown.map((e) => {
              const other = byId.get(e.a === node.id ? e.b : e.a)!
              return (
                <li key={e.id}>
                  <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => onSelect(e.id)}>
                    {EDGE_TEXT[e.kind]} with {other.name}
                  </button>
                  <Issues e={e} />
                </li>
              )
            })}
            {node.role === 'hub' && bad.length > shown.length && (
              <li className="text-muted-foreground">and {plural(bad.length - shown.length, 'more')}, in the table below</li>
            )}
          </ul>
        )}
      </div>
    )
  }
  if (edge) {
    const a = byId.get(edge.a)!
    const b = byId.get(edge.b)!
    return (
      <div className="space-y-2 text-sm">
        <p className="font-semibold">
          {EDGE_TEXT[edge.kind]}:{' '}
          <button type="button" className="underline-offset-2 hover:underline" onClick={() => onSelect(a.id)}>
            {a.name}
          </button>{' '}
          –{' '}
          <button type="button" className="underline-offset-2 hover:underline" onClick={() => onSelect(b.id)}>
            {b.name}
          </button>
        </p>
        {edge.kind === 'wan' && (
          <p className="text-muted-foreground">Hubs of a Standard Virtual WAN reach each other through the WAN, with no peering of their own.</p>
        )}
        {(edge.kind === 'peering' || edge.kind === 'vwan') && (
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
          <Issues e={edge} />
        ) : (
          (edge.kind === 'peering' || edge.kind === 'vwan') && <p className="text-pair-green">No problems in its flags.</p>
        )}
      </div>
    )
  }
  return <Muted>Select a network or a line to see its details. Drag to move around, scroll or use the buttons to zoom; Tab moves through the networks.</Muted>
}

/**
 * Pan and zoom over a drawing of the given size, in a box whose size is
 * measured. Until the user moves it, the view is fitted to the drawing; a
 * moved view belongs to the key it was made for (the imported estate), so new
 * imports fit again while expanding a hub keeps the view where it was.
 */
function useViewport(width: number, height: number, key: unknown) {
  // A callback ref: the box appears only once the imports have loaded, and measuring starts then.
  const [el, box] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ w: 800, h: 500 })
  const [moved, setMoved] = useState<{ key: unknown; view: View }>()

  const fitted = useMemo((): View => {
    const s = Math.min(size.w / width, size.h / height)
    const w = size.w / s
    const h = size.h / s
    return { x: (width - w) / 2, y: (height - h) / 2, w, h }
  }, [size, width, height])
  const view = moved && moved.key === key ? moved.view : fitted
  const scale = size.w / view.w
  const minScale = Math.min(size.w / width, size.h / height) * 0.5

  const move = useCallback((to: (v: View) => View) => setMoved((m) => ({ key, view: to(m && m.key === key ? m.view : fitted) })), [key, fitted])
  const fit = useCallback(() => setMoved(undefined), [])
  const zoomAt = useCallback(
    (factor: number, fx = 0.5, fy = 0.5) =>
      move((v) => {
        const next = Math.min(3, Math.max(minScale, (size.w / v.w) * factor))
        const w = size.w / next
        const h = size.h / next
        return { x: v.x + (v.w - w) * fx, y: v.y + (v.h - h) * fy, w, h }
      }),
    [move, size, minScale],
  )
  const centreOn = useCallback(
    (n: { x: number; y: number; w: number; h: number }, zoom?: number) =>
      move((v) => {
        const s = zoom ? Math.max(size.w / v.w, zoom) : size.w / v.w
        const w = size.w / s
        const h = size.h / s
        return { x: n.x + n.w / 2 - w / 2, y: n.y + n.h / 2 - h / 2, w, h }
      }),
    [move, size],
  )
  const panBy = useCallback((dx: number, dy: number) => move((v) => ({ ...v, x: v.x - dx * (v.w / size.w), y: v.y - dy * (v.h / size.h) })), [move, size])

  useEffect(() => {
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth || 800, h: el.clientHeight || 500 })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])

  // Wheel zoom around the pointer; it has to be a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(Math.exp(-ev.deltaY * 0.0015), (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [el, zoomAt])

  return { box, view, scale, fit, zoomAt, centreOn, panBy }
}

export default function Topology() {
  const { files, loading, error } = useImports()
  const [selected, setSelected] = useState<string>()
  const [problemsOnly, setProblemsOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [allRows, setAllRows] = useState(false)
  const estate = useMemo(() => buildEstate(files), [files])
  const [merge, setMerge] = useState(true)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const topo = useMemo(() => buildTopology(estate, { merge, expanded }), [estate, merge, expanded])
  const byId = useMemo(() => new Map(topo.nodes.map((n) => [n.id, n])), [topo])
  const edgeById = useMemo(() => new Map(topo.edges.map((e) => [e.id, e])), [topo])
  const byName = useMemo(() => new Map(topo.nodes.map((n) => [n.name.toLowerCase(), n])), [topo])
  const links = useMemo(() => {
    const m = new Map<string, TopoEdge[]>()
    for (const e of topo.edges)
      for (const end of [e.a, e.b]) {
        const list = m.get(end) ?? []
        list.push(e)
        m.set(end, list)
      }
    return m
  }, [topo])
  const spokes = useMemo(() => {
    const m = new Map<string, number>()
    for (const n of topo.nodes) if (n.role === 'spoke' && n.kind !== 'merged') m.set(n.group, (m.get(n.group) ?? 0) + 1)
    return m
  }, [topo])
  const { box, view, scale, fit, zoomAt, centreOn, panBy } = useViewport(topo.width, topo.height, estate)

  const node = selected ? byId.get(selected) : undefined
  const edge = selected ? edgeById.get(selected) : undefined
  // Expanding or merging a hub changes the layout: move to the hub once the new one is drawn.
  const focusAfterLayout = useRef<string | undefined>(undefined)
  const expand = useCallback((hub: string, on: boolean) => {
    setExpanded((was) => {
      const next = new Set(was)
      if (on) next.add(hub)
      else next.delete(hub)
      return next
    })
    setSelected(hub)
    focusAfterLayout.current = hub
  }, [])
  useEffect(() => {
    const id = focusAfterLayout.current
    const n = id ? byId.get(id) : undefined
    if (!n) return
    focusAfterLayout.current = undefined
    centreOn(n, 0.6)
  }, [byId, centreOn])
  const select = useCallback(
    (id: string) => {
      setSelected(id)
      const n = byId.get(id)
      if (n) centreOn(n)
    },
    [byId, centreOn],
  )

  // The drawing is built only when the topology, the filter or the label level changes; panning,
  // zooming and selecting reuse it, and the selection is drawn on a layer of its own above it.
  // Crowded cross lines are drawn only when they have problems, or in the selection layer.
  const crossCount = useMemo(() => topo.edges.filter((e) => e.cross).length, [topo])
  const base = useMemo(() => {
    const keep = topo.edges.filter((e) => !e.hidden && (!e.cross || crossCount <= MAX_CROSS || e.issues.length))
    const rank = (e: TopoEdge) => (e.issues.length ? 2 : e.kind === 'wan' ? 1 : 0)
    return [...keep].sort((a, b) => rank(a) - rank(b))
  }, [topo, crossCount])
  const hiddenCross = topo.edges.filter((e) => !e.hidden).length - base.length
  const labels = scale >= LABEL_ZOOM
  const edgeLayer = useMemo(() => base.map((e) => <EdgeLine key={e.id} e={e} dim={problemsOnly && !e.issues.length} />), [base, problemsOnly])
  const nodeLayer = useMemo(
    () =>
      topo.nodes
        .filter((n) => !n.mergedInto)
        .map((n) => (
          <NodeBox key={n.id} n={n} dim={problemsOnly && !n.problems && n.role !== 'hub'} labels={labels || n.role === 'hub'} spokes={spokes.get(n.id) ?? 0} />
        )),
    [topo, problemsOnly, labels, spokes],
  )
  // A hub's own spokes are its block: outlining hundreds of their lines would hide the rest, so a hub shows its other links.
  const selectedEdges = (
    edge
      ? [edge]
      : node
        ? (links.get(node.id) ?? []).filter((e) => node.role !== 'hub' || byId.get(e.a === node.id ? e.b : e.a)?.group !== node.id || e.kind === 'vpn')
        : []
  ).filter((e) => !e.hidden)

  // Drag to pan; a press that doesn't move picks what is under it.
  const drag = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined)
  const onPointerDown = (ev: PointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0) return
    drag.current = { x: ev.clientX, y: ev.clientY, moved: false }
    ev.currentTarget.setPointerCapture(ev.pointerId)
  }
  const onPointerMove = (ev: PointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (!d) return
    const dx = ev.clientX - d.x
    const dy = ev.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    panBy(dx, dy)
    d.x = ev.clientX
    d.y = ev.clientY
  }
  const onPointerUp = (ev: PointerEvent<SVGSVGElement>) => {
    const d = drag.current
    drag.current = undefined
    if (!d || d.moved) return
    // Pointer capture retargets the event to the SVG: find what was under the pointer.
    const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-id]')
    setSelected(hit?.getAttribute('data-id') ?? undefined)
  }
  const onKeyDown = (ev: KeyboardEvent<SVGSVGElement>) => {
    const id = (ev.target as Element).closest('[data-id]')?.getAttribute('data-id')
    if (id && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault()
      setSelected(id)
    }
  }
  const onFocus = (ev: FocusEvent<SVGSVGElement>) => {
    const id = (ev.target as Element).closest('[data-id]')?.getAttribute('data-id')
    const n = id ? byId.get(id) : undefined
    if (n && (n.x < view.x || n.y < view.y || n.x + n.w > view.x + view.w || n.y + n.h > view.y + view.h)) centreOn(n, 0.8)
  }
  const find = (text: string) => {
    setSearch(text)
    const n = byName.get(text.trim().toLowerCase())
    if (n) {
      setSelected(n.id)
      centreOn(n, 0.9)
    }
  }

  const counts = useMemo(() => {
    const c = { hub: 0, spoke: 0, site: 0, loose: 0, boxes: 0 }
    for (const n of topo.nodes) {
      if (n.kind === 'merged') c.boxes++
      else c[n.role]++
      if (n.role === 'spoke' && !n.mergedInto && n.kind !== 'merged') c.boxes++
    }
    return c
  }, [topo])
  const { linked, problems, healthy } = useMemo(() => {
    const all = topo.edges.filter((e) => (e.kind === 'peering' || e.kind === 'vwan') && !e.merged)
    return { linked: all, problems: all.filter((e) => e.issues.length), healthy: all.filter((e) => !e.issues.length) }
  }, [topo])
  // Built once per topology or selection, so panning and zooming don't rebuild thousands of elements.
  const suggestions = useMemo(
    () => (
      <datalist id="topo-names">
        {topo.nodes
          .filter((n) => n.kind !== 'merged')
          .map((n) => (
            <option key={n.id} value={n.name}>
              {KIND_TEXT[n.kind]}
            </option>
          ))}
      </datalist>
    ),
    [topo],
  )
  const tableSection = useMemo(() => {
    if (!linked.length) return null
    const rows = [...problems, ...(allRows ? healthy : healthy.slice(0, 25))]
    return (
      <Section
        title={`Peerings and vWAN connections: ${linked.length.toLocaleString()}, ${problems.length ? `${problems.length.toLocaleString()} with problems` : 'no problems'}`}
      >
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
            {rows.map((e) => {
              const a = byId.get(e.a)!
              const b = byId.get(e.b)!
              return (
                <TableRow key={e.id} className={cn('cursor-pointer', selected === e.id && 'bg-muted/50')} onClick={() => select(e.id)}>
                  <TableCell className="font-medium">
                    {a.name} – {b.name}
                  </TableCell>
                  <TableCell>
                    <Side node={a} p={e.ab} />
                  </TableCell>
                  <TableCell>
                    <Side node={b} p={e.ba} />
                  </TableCell>
                  <TableCell className="text-sm">{e.issues.length ? <Issues e={e} /> : <span className="text-muted-foreground">none</span>}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {!allRows && healthy.length > 25 && (
          <Button variant="outline" size="sm" onClick={() => setAllRows(true)}>
            Show the other {plural(healthy.length - 25, 'healthy one')}
          </Button>
        )}
      </Section>
    )
  }, [linked, problems, healthy, allRows, byId, selected, select])
  const hubs = useMemo(() => topo.nodes.filter((n) => n.role === 'hub'), [topo])

  return (
    <ToolPage
      title="Topology"
      description="The imported VNets with their peerings, vWAN hubs and on-prem sites: each hub with its sites above and its spokes below, the hubs side by side. A peering whose flags don't fit together is drawn in amber or red, and so is the network it belongs to; both sides' flags are in the table below."
    >
      {error && <ErrorText>Could not read the browser database: {error}</ErrorText>}
      {!loading && !estate.imported.has('vnets') ? (
        <Muted>
          Needs the VNets results, and the peerings to draw lines. Bring them in on the{' '}
          <Link to="/imports" className="underline underline-offset-2 hover:text-foreground">
            Imported data
          </Link>{' '}
          page, or load the sample estate there.
        </Muted>
      ) : (
        !loading && (
          <>
            <p className="text-sm">
              {plural(counts.hub, 'hub')} · {plural(counts.spoke, 'spoke')}
              {counts.boxes < counts.spoke && ` (drawn as ${plural(counts.boxes, 'box', 'boxes')})`} · {plural(counts.site, 'on-prem site')}
              {counts.loose > 0 && ` · ${plural(counts.loose, 'network')} without links`}
              {' · '}
              <span className={problems.length ? 'text-amber-700 dark:text-amber-400' : 'text-pair-green'}>
                {problems.length ? `${plural(problems.length, 'peering')} with problems` : 'no peering problems'}
              </span>
            </p>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <div className="space-y-1.5">
                <Label htmlFor="topo-find">Find a network</Label>
                <Input
                  id="topo-find"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                  list="topo-names"
                  placeholder="vnet-spoke1"
                  className="w-64 font-mono"
                  spellCheck={false}
                />
                {suggestions}
              </div>
              <label className="flex h-9 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
                Highlight problems only
              </label>
              <label className="flex h-9 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={merge} onChange={(e) => setMerge(e.target.checked)} />
                Merge healthy spokes
              </label>
              <div className="flex gap-1" role="toolbar" aria-label="Zoom">
                <Button variant="outline" size="icon" onClick={() => zoomAt(1.4)} aria-label="Zoom in">
                  <Plus />
                </Button>
                <Button variant="outline" size="icon" onClick={() => zoomAt(1 / 1.4)} aria-label="Zoom out">
                  <Minus />
                </Button>
                <Button variant="outline" size="sm" onClick={fit}>
                  <Maximize /> Fit
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground" aria-hidden>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-6 border-t-2 border-muted-foreground/70" /> peering
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-6 border-t-2 border-sky-500" /> vWAN connection
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-6 border-t-2 border-dashed border-sky-500" /> hubs of one Virtual WAN
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-6 border-t-2 border-dashed border-muted-foreground/70" /> VPN
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-6 border-t-2 border-amber-500" /> warning
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-6 border-t-2 border-destructive" /> error
              </span>
              <span>dashed box: on-prem, or not imported</span>
            </div>
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
              <div ref={box} className="relative h-[min(72vh,52rem)] min-h-96 touch-none overflow-hidden rounded-lg border bg-card/30 select-none">
                {/* The drawing is a pan surface; its boxes take the keys, through the handlers here. */}
                {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
                <svg
                  viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
                  className="block size-full cursor-grab active:cursor-grabbing"
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG has no group element
                  role="group"
                  aria-label="Network topology"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onKeyDown={onKeyDown}
                  onFocus={onFocus}
                >
                  {edgeLayer}
                  {nodeLayer}
                  {/* The selection: its lines drawn again on top, and a ring around the selected network. */}
                  <g className="pointer-events-none">
                    {selectedEdges.map((e) => (
                      <path key={e.id} d={e.path} fill="none" className="stroke-ring" strokeWidth={4} strokeLinejoin="round" />
                    ))}
                    {node && (
                      <rect x={node.x - 4} y={node.y - 4} width={node.w + 8} height={node.h + 8} rx={14} fill="none" className="stroke-ring" strokeWidth={3} />
                    )}
                  </g>
                </svg>
                {/* Zoomed out, hub names are page text over the drawing, so they stay readable. */}
                {!labels &&
                  hubs.map((n) => (
                    <span
                      key={n.id}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded bg-background/80 px-1 text-xs font-semibold whitespace-nowrap"
                      style={{ left: (n.x + n.w / 2 - view.x) * scale, top: (n.y - view.y) * scale - 2 }}
                    >
                      {n.name}
                    </span>
                  ))}
                {hiddenCross > 0 && (
                  <p className="pointer-events-none absolute bottom-2 left-3 text-xs text-muted-foreground">
                    {plural(hiddenCross, 'more link')} between groups, drawn when you select one of their networks.
                  </p>
                )}
              </div>
              <div className="max-h-[min(72vh,52rem)] overflow-auto rounded-lg border bg-card/40 p-4" aria-live="polite">
                <Details node={node} edge={edge} byId={byId} links={links} spokes={spokes} onSelect={select} expanded={expanded} onExpand={expand} />
              </div>
            </div>
            {!estate.imported.has('peerings') && <Muted>No peerings imported: the networks are drawn without lines.</Muted>}
            {tableSection}
          </>
        )
      )}
    </ToolPage>
  )
}
