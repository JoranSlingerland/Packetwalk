import { sizeOf, type Cidr } from '@/core/ip'

const share = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 10000n) / whole) / 100)

/**
 * Where a network sits in the supernet, drawn as a magnifier: a thin line for
 * the supernet with the network's slice marked, widening into the network's
 * own full-width bar below it.
 */
export function ZoomLink({ supernet, space, color }: { supernet: Cidr; space: Cidr; color: string }) {
  const start = share(space.network - supernet.network, sizeOf(supernet))
  const width = Math.max(share(sizeOf(space), sizeOf(supernet)), 0.4)
  const end = Math.min(100, start + width)
  return (
    <div className="relative h-6" aria-hidden>
      <div className="absolute inset-x-0 top-0 h-1 rounded-full bg-muted" />
      <div className="absolute top-0 h-1 rounded-full" style={{ left: `${start}%`, width: `${end - start}%`, backgroundColor: color }} />
      <svg className="absolute inset-x-0 top-1 h-5 w-full" viewBox="0 0 100 20" preserveAspectRatio="none">
        <polygon points={`${start},0 ${end},0 100,20 0,20`} style={{ fill: color, fillOpacity: 0.12 }} />
        <line x1={start} y1={0} x2={0} y2={20} style={{ stroke: color, strokeOpacity: 0.6 }} vectorEffect="non-scaling-stroke" />
        <line x1={end} y1={0} x2={100} y2={20} style={{ stroke: color, strokeOpacity: 0.6 }} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}
