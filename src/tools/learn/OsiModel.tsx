import { Badge } from '@/components/ui/badge'
import { FactList, Muted, Section } from '@/components/tool-page'
import { ENCAPSULATION, OSI_LAYERS, WALKTHROUGHS } from '@/core/learn'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'
import { StepNav } from './step-nav'

/** Where each TCP/IP layer sits against the seven OSI rows. */
const TCPIP = [
  { name: 'Application', rows: '1 / span 3' },
  { name: 'Transport', rows: '4 / span 1' },
  { name: 'Internet', rows: '5 / span 1' },
  { name: 'Link', rows: '6 / span 2' },
]

export function OsiModel({ step, onStep, onOpen }: { step: number; onStep: (index: number) => void; onOpen: (id: string) => void }) {
  const [picked, setPicked] = useUrlState('layer', '')
  const encap = ENCAPSULATION[step]!
  // The layer shown follows the request down the stack until one is clicked.
  const current = Number(picked) || encap.layer
  const layer = OSI_LAYERS.find((l) => l.number === current)!
  const explained = WALKTHROUGHS.filter((w) => w.layer === current)

  return (
    <div className="space-y-12">
      <Section title="The seven layers">
        <Muted>
          Each layer does one job and talks only to the same layer at the other end, through the layers below it. Real networks run TCP/IP, which folds the top
          three into one and the bottom two into one; the OSI numbers stuck anyway (a “layer 7 load balancer”, a “layer 2 problem”).
        </Muted>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-1.5">
            {OSI_LAYERS.map((l, i) => (
              <button
                key={l.number}
                type="button"
                onClick={() => setPicked(String(l.number))}
                aria-pressed={l.number === current}
                style={{ gridRow: i + 1, gridColumn: 1 }}
                className={cn(
                  'flex items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                  l.number === current ? 'border-(--group) bg-[color-mix(in_oklab,var(--group)_14%,var(--card))]' : 'bg-card hover:bg-accent',
                )}
              >
                <span className={cn('w-5 font-mono text-sm font-semibold', l.number === current ? 'text-(--group)' : 'text-muted-foreground')}>{l.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{l.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{l.examples.slice(0, 3).join(', ')}</span>
                </span>
                <span className="hidden text-xs text-muted-foreground sm:inline">{l.pdu.split(' (')[0]}</span>
              </button>
            ))}
            {TCPIP.map((t) => (
              <div
                key={t.name}
                style={{ gridRow: t.rows, gridColumn: 2 }}
                className="flex items-center justify-center rounded-md border border-dashed px-1 text-center text-xs text-muted-foreground"
              >
                {t.name}
              </div>
            ))}
            <p className="col-span-2 text-xs text-muted-foreground">Right: the TCP/IP model’s four layers.</p>
          </div>

          <div className="min-w-0 space-y-4" aria-live="polite">
            <h3 className="text-lg font-semibold">
              Layer {layer.number}: {layer.name}
            </h3>
            <p className="max-w-[70ch] text-sm leading-relaxed">{layer.role}</p>
            <FactList
              rows={[
                ['Unit of data', layer.pdu],
                ['Decides on', layer.sees],
                ['TCP/IP layer', layer.tcpip],
              ]}
            />
            <div className="space-y-1.5">
              <h4 className="text-sm font-semibold">Protocols</h4>
              <div className="flex flex-wrap gap-1.5">
                {layer.examples.map((e) => (
                  <Badge key={e} variant="secondary">
                    {e}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <h4 className="text-sm font-semibold">In Azure</h4>
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
                {layer.azure.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
            {explained.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold">Step through how they work</h4>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {explained.map((w) => (
                    <button key={w.id} type="button" className="text-(--group) underline-offset-2 hover:underline" onClick={() => onOpen(w.id)}>
                      {w.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </Section>

      <Section title="Follow a request down the stack">
        <Muted>A browser asks https://203.0.113.10/ for its home page. Each layer wraps what it got from the one above in its own header.</Muted>
        <StepNav
          titles={ENCAPSULATION.map((s) => s.title)}
          index={step}
          onChange={(i) => {
            setPicked('')
            onStep(i)
          }}
        />
        <div className="space-y-4" aria-live="polite">
          <h3 className="font-semibold">{encap.title}</h3>
          <p className="max-w-[75ch] text-sm leading-relaxed">{encap.text}</p>
          <div className="flex flex-wrap gap-1">
            {encap.parts.map((p, i) => {
              const on = p.layer === encap.layer
              return (
                <div
                  key={`${p.label}-${i}`}
                  className={cn(
                    'flex min-w-16 flex-col justify-center rounded-md border px-3 py-2 text-xs motion-safe:animate-in motion-safe:fade-in',
                    p.bytes === undefined && 'min-w-40 flex-1',
                    on ? 'border-(--group) bg-[color-mix(in_oklab,var(--group)_16%,var(--card))]' : 'bg-card',
                  )}
                >
                  <span className="font-semibold">{p.label}</span>
                  <span className="font-mono text-muted-foreground">
                    L{p.layer}
                    {p.bytes !== undefined && ` · ${p.bytes} B`}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </Section>
    </div>
  )
}
