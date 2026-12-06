import type { ReactNode } from 'react'
import { Tip } from '@/components/ui/tooltip'
import { compareCidr, formatCidr, sizeOf, subtract, type Cidr } from '@/core/ip'
import { cn } from '@/lib/utils'

export interface BarBlock {
  cidr: Cidr
  /** Shown inside the block when it is wide enough. */
  label: string
  /** Hover and focus text. */
  tip: ReactNode
  /** Background and text colour classes. */
  className: string
  error?: boolean
  /** Marked, e.g. because its line is selected elsewhere. */
  active?: boolean
  /** Pointer enters (true) or leaves (false) the block. */
  onHover?: (on: boolean) => void
}

const share = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 10000n) / whole) / 100)

/**
 * One address range as a bar: the given blocks and the free space between them, to scale and in
 * address order. Overlapping blocks would draw on top of each other, so later ones are skipped;
 * callers flag overlaps in their own lists.
 */
export function AddressBar({ range, blocks, label }: { range: Cidr; blocks: BarBlock[]; label: string }) {
  const total = sizeOf(range)
  const free: BarBlock[] = subtract(
    [range],
    blocks.map((b) => b.cidr),
  ).map((cidr) => ({
    cidr,
    label: `/${cidr.prefix}`,
    tip: <>Free: {formatCidr(cidr)}</>,
    className: 'bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-muted)_6px_8px)] text-muted-foreground',
  }))
  const shown: BarBlock[] = []
  let cursor = range.network
  for (const b of [...blocks, ...free].sort((x, y) => compareCidr(x.cidr, y.cidr))) {
    if (b.cidr.network < cursor) continue
    shown.push(b)
    cursor = b.cidr.network + sizeOf(b.cidr)
  }
  return (
    <ol className="flex h-11 w-full overflow-hidden rounded-md border" aria-label={label}>
      {shown.map((b) => {
        const pct = share(sizeOf(b.cidr), total)
        const text = formatCidr(b.cidr)
        return (
          <Tip key={text} content={b.tip}>
            {/* Hover only adds a highlight; keyboard users get the same from the plan text's cursor. */}
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
            <li
              aria-label={`${b.label} ${text}`}
              className={cn(
                'flex min-w-1 items-center justify-center overflow-hidden border-r border-background px-1 text-[0.7rem] leading-tight whitespace-nowrap last:border-r-0',
                b.className,
                b.error && 'ring-2 ring-destructive ring-inset',
                b.active && 'shadow-[inset_0_0_0_2px_var(--foreground)]',
              )}
              onMouseEnter={b.onHover && (() => b.onHover!(true))}
              onMouseLeave={b.onHover && (() => b.onHover!(false))}
              style={{ flexGrow: pct, flexBasis: 0 }}
            >
              {pct >= 7 && b.label}
            </li>
          </Tip>
        )
      })}
    </ol>
  )
}
