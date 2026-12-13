import { useState } from 'react'
import { X } from 'lucide-react'
import type { HeaderLayout, Message } from '@/core/learn'
import { cn } from '@/lib/utils'
import { RfcText } from '@/components/rfc-text'

export interface DrawnMessage {
  key: string
  message: Message
  /** Added by the step on screen; earlier steps' arrows are drawn quiet. */
  current: boolean
}

/** Who sends what to whom, top to bottom: one lifeline per actor, one row per message. */
export function SequenceDiagram({ actors, messages }: { actors: string[]; messages: DrawnMessage[] }) {
  const columns = { gridTemplateColumns: `repeat(${actors.length}, minmax(0, 1fr))` }
  return (
    <figure className="overflow-x-auto" aria-label="Sequence diagram">
      <div className={cn('relative pb-3', actors.length > 3 ? 'min-w-[34rem]' : 'min-w-[22rem]')}>
        <div className="pointer-events-none absolute inset-0 grid" style={columns} aria-hidden>
          {actors.map((a) => (
            <div key={a} className="w-px justify-self-center bg-foreground/15" />
          ))}
        </div>
        <div className="relative grid gap-y-0.5" style={columns}>
          {actors.map((a, i) => (
            <div key={a} className="mx-1 rounded-md border bg-card px-2 py-1.5 text-center text-xs font-semibold" style={{ gridRow: 1, gridColumn: i + 1 }}>
              {a}
            </div>
          ))}
          {messages.map((d, row) => (
            <Arrow {...d} key={d.key} row={row + 2} />
          ))}
          {messages.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground" style={{ gridRow: 2, gridColumn: `1 / span ${actors.length}` }}>
              Nothing sent yet.
            </p>
          )}
        </div>
      </div>
    </figure>
  )
}

function Arrow({ message: m, current, row }: DrawnMessage & { row: number }) {
  const lo = Math.min(m.from, m.to)
  const span = Math.abs(m.to - m.from) + 1
  // From the centre of the first column to the centre of the last.
  const inset = `${50 / span}%`
  const right = m.to > m.from
  return (
    <div
      className={cn('relative flex min-h-11 flex-col justify-end pb-1.5', current ? 'text-(--group)' : 'text-muted-foreground/70')}
      style={{ gridRow: row, gridColumn: `${lo + 1} / span ${span}` }}
    >
      <div
        className={cn('relative', current && 'motion-safe:animate-in motion-safe:duration-300 motion-safe:fade-in')}
        style={{ marginLeft: inset, marginRight: inset }}
      >
        <div className={cn('mb-1 px-1 text-center text-xs leading-snug text-balance', current ? 'font-semibold' : '')}>{m.label}</div>
        {m.lost ? (
          <div className={cn('relative h-0 border-t-2 border-dashed border-current', right ? 'mr-[35%]' : 'ml-[35%]')}>
            <X className={cn('absolute -top-[9px] size-4 stroke-3 text-destructive', right ? '-right-2' : '-left-2')} aria-label="lost" />
          </div>
        ) : (
          <div className="relative h-0 border-t-2 border-current">
            <span
              className={cn(
                'absolute -top-[6px] h-0 w-0 border-y-[5px] border-y-transparent',
                right ? '-right-px border-l-[9px] border-l-current' : '-left-px border-r-[9px] border-r-current',
              )}
              aria-hidden
            />
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * A header as the RFCs draw it: 32 bits to a row, each field as wide as its
 * bits. The step's fields are marked; any field can be clicked for its note.
 */
export function HeaderDiagram({ layout, highlight, values = {} }: { layout: HeaderLayout; highlight: string[]; values?: Record<string, string> }) {
  const [picked, setPicked] = useState<string>()
  const marked = new Set(highlight)
  const explained = picked ? layout.fields.filter((f) => f.key === picked) : layout.fields.filter((f) => marked.has(f.key))
  const columns = { gridTemplateColumns: 'repeat(32, minmax(0, 1fr))' }

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <div className="min-w-[44rem] space-y-1">
          <div className="grid font-mono text-[0.6rem] text-muted-foreground" style={columns} aria-hidden>
            {Array.from({ length: 32 }, (_, i) => (
              <span key={i} className={cn('text-center', i % 8 === 0 && 'font-semibold text-foreground')}>
                {i}
              </span>
            ))}
          </div>
          <div className="grid auto-rows-[2.75rem] gap-px overflow-hidden rounded-md border bg-border" style={columns}>
            {layout.fields.map((f) => {
              const on = marked.has(f.key)
              const narrow = f.bits < 4
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setPicked(picked === f.key ? undefined : f.key)}
                  title={`${f.long ?? f.name}: ${f.bits} bit${f.bits === 1 ? '' : 's'}${f.optional ? ', optional' : ''}`}
                  aria-pressed={picked === f.key}
                  className={cn(
                    'flex min-w-0 flex-col items-center justify-center overflow-hidden px-0.5 text-center leading-tight transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring',
                    on
                      ? 'bg-[color-mix(in_oklab,var(--group)_20%,var(--card))] font-semibold text-foreground'
                      : 'bg-card text-muted-foreground hover:bg-accent',
                    picked === f.key && 'ring-2 ring-(--group) ring-inset',
                    f.optional && 'italic',
                  )}
                  style={{ gridColumn: `span ${Math.min(f.bits, 32)}`, gridRow: f.bits > 32 ? `span ${f.bits / 32}` : undefined }}
                >
                  <span className={cn('max-w-full truncate', narrow ? 'text-[0.65rem]' : 'text-xs')}>{f.name}</span>
                  {values[f.key] !== undefined && <span className="max-w-full truncate font-mono text-xs text-(--group)">{values[f.key]}</span>}
                </button>
              )
            })}
          </div>
          {layout.after?.map((a) => (
            <div key={a.key} title={a.note} className="rounded-md border border-dashed px-3 py-2 text-center text-xs text-muted-foreground">
              {a.name}
            </div>
          ))}
        </div>
      </div>
      {explained.length > 0 && (
        <dl className="grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
          {explained.map((f) => (
            <div key={f.key} className="contents">
              <dt className="font-semibold">
                {f.long ?? f.name}
                <span className="font-normal text-muted-foreground">
                  {' '}
                  · {f.bits} bit{f.bits === 1 ? '' : 's'}
                </span>
                {values[f.key] !== undefined && <span className="ml-2 font-mono text-(--group)">{values[f.key]}</span>}
              </dt>
              <dd className="text-muted-foreground">
                <RfcText text={f.note} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-xs text-muted-foreground">
        {picked ? (
          <button type="button" className="underline" onClick={() => setPicked(undefined)}>
            Back to this step’s fields
          </button>
        ) : (
          'Click any field for what it does.'
        )}{' '}
        {layout.name}, <RfcText text={layout.reference} />.
      </p>
    </div>
  )
}
