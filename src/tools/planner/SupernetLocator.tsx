import { containsCidr, formatCidr, sizeOf, type Cidr } from '@/core/ip'
import type { PlacedNetwork } from '@/core/plan'
import { pct, ROLE_VAR } from './shared'

const share = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 10000n) / whole) / 100)

/**
 * Where one address space of a network sits in the supernet: a small strip of
 * the whole supernet with the other networks in grey and this one in its role
 * colour, then the share it takes.
 */
export function SupernetLocator({ supernet, space, net, networks }: { supernet: Cidr; space: Cidr; net: PlacedNetwork; networks: PlacedNetwork[] }) {
  const whole = sizeOf(supernet)
  const segment = (c: Cidr) => ({
    left: share(c.network - supernet.network, whole),
    width: Math.max(share(sizeOf(c), whole), 0.5),
  })
  const others = networks.flatMap((n) => n.spaces.filter((c) => c !== space && c.version === supernet.version && containsCidr(supernet, c)))
  const self = segment(space)
  return (
    <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground" title={`${formatCidr(space)} in the supernet ${formatCidr(supernet)}`}>
      <span className="shrink-0">
        in <span className="font-mono">{formatCidr(supernet)}</span>
      </span>
      <div className="relative h-2 min-w-16 flex-1 overflow-hidden rounded-sm bg-muted" aria-hidden>
        {others.map((c) => {
          const s = segment(c)
          return <div key={formatCidr(c)} className="absolute inset-y-0 bg-foreground/20" style={{ left: `${s.left}%`, width: `${s.width}%` }} />
        })}
        <div className="absolute inset-y-0 rounded-sm" style={{ left: `${self.left}%`, width: `${self.width}%`, backgroundColor: ROLE_VAR[net.role] }} />
      </div>
      <span className="shrink-0 tabular-nums">{pct(sizeOf(space), whole)}%</span>
    </div>
  )
}
