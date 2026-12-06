import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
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
  /** Pointer or keyboard focus enters (true) or leaves (false) the block. */
  onHover?: (on: boolean) => void
  /** Click or Enter: e.g. jump to the block's line. Any block with one makes the bar keyboard-navigable. */
  onSelect?: () => void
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
  const interactive = blocks.some((b) => b.onSelect)
  return interactive ? <KeyboardBar shown={shown} total={total} label={label} /> : <StaticBar shown={shown} total={total} label={label} />
}

const blockClass = (b: BarBlock) =>
  cn(
    'flex min-w-1 items-center justify-center overflow-hidden border-r border-background px-1 text-[0.7rem] leading-tight whitespace-nowrap last:border-r-0',
    b.className,
    b.error && 'ring-2 ring-destructive ring-inset',
    b.active && 'shadow-[inset_0_0_0_2px_var(--foreground)]',
  )

function StaticBar({ shown, total, label }: { shown: BarBlock[]; total: bigint; label: string }) {
  return (
    <ol className="flex h-11 w-full overflow-hidden rounded-md border" aria-label={label}>
      {shown.map((b) => {
        const pct = share(sizeOf(b.cidr), total)
        const text = formatCidr(b.cidr)
        return (
          <Tip key={text} content={b.tip}>
            {/* Hover only adds a highlight. */}
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
            <li
              aria-label={`${b.label} ${text}`}
              className={blockClass(b)}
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

/**
 * The bar as one tab stop (a roving tabindex): ← → Home End move between blocks, focus shows the
 * block's tip and lights up its line, Enter or a click selects it. Free blocks are stops too, so
 * their ranges can be read.
 */
function KeyboardBar({ shown, total, label }: { shown: BarBlock[]; total: bigint; label: string }) {
  const [current, setCurrent] = useState(0)
  const at = Math.min(current, shown.length - 1)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const move = (e: KeyboardEvent, i: number) => {
    const next = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: shown.length - 1 }[e.key]
    if (next === undefined || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    const n = Math.max(0, Math.min(shown.length - 1, next))
    setCurrent(n)
    buttons.current[n]?.focus()
  }
  return (
    <ol className="flex h-11 w-full overflow-hidden rounded-md border" aria-label={`${label}. Use the arrow keys to move between blocks.`}>
      {shown.map((b, i) => {
        const pct = share(sizeOf(b.cidr), total)
        const text = formatCidr(b.cidr)
        return (
          <li key={text} className="flex min-w-1" style={{ flexGrow: pct, flexBasis: 0 }}>
            <Tip content={b.tip}>
              <button
                ref={(el) => {
                  buttons.current[i] = el
                }}
                type="button"
                tabIndex={i === at ? 0 : -1}
                aria-label={`${b.label} ${text}`}
                className={cn(
                  blockClass(b),
                  'w-full cursor-default outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                  b.onSelect && 'cursor-pointer',
                )}
                onMouseEnter={b.onHover && (() => b.onHover!(true))}
                onMouseLeave={b.onHover && (() => b.onHover!(false))}
                onFocus={() => {
                  setCurrent(i)
                  b.onHover?.(true)
                }}
                onBlur={b.onHover && (() => b.onHover!(false))}
                onClick={b.onSelect}
                onKeyDown={(e) => move(e, i)}
              >
                {pct >= 7 && b.label}
              </button>
            </Tip>
          </li>
        )
      })}
    </ol>
  )
}
