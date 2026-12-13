import { Badge } from '@/components/ui/badge'
import { NativeSelect } from '@/components/ui/native-select'
import { Muted, Section, ToolPage } from '@/components/tool-page'
import { RfcText } from '@/components/rfc-text'
import { ENCAPSULATION, headerById, WALKTHROUGHS, walkthroughById, type Walkthrough } from '@/core/learn'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'
import { HeaderDiagram, SequenceDiagram, type DrawnMessage } from './diagrams'
import { OsiModel } from './OsiModel'
import { stepIndex } from './step-index'
import { StepNav } from './step-nav'

const OSI = 'osi'

function Topics({ topic, onPick }: { topic: string; onPick: (id: string) => void }) {
  const item = (id: string, label: string, number?: number) => (
    <li key={id}>
      <button
        type="button"
        onClick={() => onPick(id)}
        aria-current={topic === id ? 'page' : undefined}
        className={cn(
          'flex w-full items-baseline gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
          topic === id ? 'bg-[color-mix(in_oklab,var(--group)_14%,var(--card))] font-semibold' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        )}
      >
        <span className="w-7 shrink-0 text-right font-mono text-xs text-muted-foreground">{number ?? ''}</span>
        {label}
      </button>
    </li>
  )
  return (
    <>
      <div className="space-y-1.5 lg:hidden">
        <label htmlFor="topic" className="text-sm font-semibold">
          Topic
        </label>
        <NativeSelect id="topic" className="block w-full max-w-sm" value={topic} onChange={(e) => onPick(e.target.value)}>
          <option value={OSI}>The OSI model</option>
          {WALKTHROUGHS.map((w) => (
            <option key={w.id} value={w.id}>
              {w.number !== undefined ? `${w.number} · ` : ''}
              {w.name}: {w.full}
            </option>
          ))}
        </NativeSelect>
      </div>
      <nav aria-label="Topics" className="hidden space-y-4 lg:block">
        <ul>{item(OSI, 'The OSI model')}</ul>
        <div className="space-y-1">
          <h2 className="px-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">IP</h2>
          <ul>{WALKTHROUGHS.filter((w) => w.number === undefined).map((w) => item(w.id, w.name))}</ul>
        </div>
        <div className="space-y-1">
          <h2 className="px-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Carried by IP, by number</h2>
          <ul>
            {WALKTHROUGHS.filter((w) => w.number !== undefined)
              .sort((a, b) => a.number! - b.number!)
              .map((w) => item(w.id, w.name, w.number))}
          </ul>
        </div>
      </nav>
    </>
  )
}

function WalkthroughView({ w, index, onStep }: { w: Walkthrough; index: number; onStep: (index: number) => void }) {
  const step = w.steps[index]!
  const messages: DrawnMessage[] = w.steps
    .slice(0, index + 1)
    .flatMap((s, i) => (s.messages ?? []).map((m, j) => ({ key: `${i}-${j}`, message: m, current: i === index })))
  const header = step.header && headerById(step.header.id)

  return (
    <div className="space-y-8">
      <Section title={`${w.name}: ${w.full}`}>
        <div className="flex flex-wrap gap-1.5">
          {w.number !== undefined && <Badge variant="secondary">IP protocol {w.number}</Badge>}
          <Badge variant="outline">OSI layer {w.layer}</Badge>
        </div>
        <Muted>{w.summary}</Muted>
      </Section>

      <div className="space-y-6">
        <StepNav titles={w.steps.map((s) => s.title)} index={index} onChange={onStep} />
        <div className="grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]">
          <div className="space-y-3" aria-live="polite">
            <h3 className="text-lg font-semibold">
              <span className="mr-2 font-mono text-(--group)">{index + 1}</span>
              {step.title}
            </h3>
            {step.text.map((p) => (
              <p key={p} className="max-w-[70ch] text-sm leading-relaxed">
                <RfcText text={p} />
              </p>
            ))}
          </div>
          <SequenceDiagram actors={w.actors} messages={messages} />
        </div>
        {header && step.header && (
          <Section title={header.name}>
            <HeaderDiagram key={`${w.id}-${index}`} layout={header} highlight={step.header.highlight} values={step.header.values} />
          </Section>
        )}
      </div>

      {w.azure && (
        <aside className="max-w-[80ch] space-y-1 rounded-lg border bg-card px-4 py-3">
          <h3 className="text-sm font-semibold">In Azure</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{w.azure}</p>
        </aside>
      )}
      <p className="text-xs text-muted-foreground">
        Sources: <RfcText text={w.reference} />.
      </p>
    </div>
  )
}

export default function HowProtocolsWork() {
  const [topic, setTopic] = useUrlState('topic', OSI)
  const [rawStep, setStep] = useUrlState('step', '1')
  const [, setLayer] = useUrlState('layer', '')
  const w = walkthroughById(topic)
  const count = w ? w.steps.length : ENCAPSULATION.length
  const index = stepIndex(rawStep, count)
  const goStep = (i: number) => setStep(String(i + 1))
  const open = (id: string) => {
    setTopic(id)
    setStep('1')
    setLayer('')
    window.scrollTo(0, 0)
  }

  return (
    <ToolPage
      title="How protocols work"
      description="The OSI model, and IPv4, IPv6 and the protocols they carry, one step at a time: what is sent, by whom, and which header fields do the work."
    >
      <div className="grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <Topics topic={w ? topic : OSI} onPick={open} />
        <div className="min-w-0">{w ? <WalkthroughView w={w} index={index} onStep={goStep} /> : <OsiModel step={index} onStep={goStep} onOpen={open} />}</div>
      </div>
    </ToolPage>
  )
}
