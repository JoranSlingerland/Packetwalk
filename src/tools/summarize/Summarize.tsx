import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CopyButton } from '@/components/copy-button'
import { Segmented } from '@/components/segmented'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { formatCidr, parseIpList, parseRange, rangeToCidrs, subtract, summarize, type Cidr } from '@/core/ip'
import { useUrlState } from '@/lib/use-url-state'
import { CompareLists } from './CompareLists'
import { InvalidList, ListInput } from './lists'

type Mode = 'summarize' | 'range' | 'subtract' | 'compare'

function cidrsOf(text: string) {
  const parsed = parseIpList(text)
  return { cidrs: parsed.entries.flatMap((e) => e.cidrs), invalid: parsed.invalid }
}

function Output({ title, cidrs, note }: { title: string; cidrs: Cidr[]; note?: string }) {
  const text = cidrs.map(formatCidr).join('\n')
  return (
    <Section title={title} actions={<CopyButton text={text} />}>
      {note && <Muted>{note}</Muted>}
      <pre className="max-h-96 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-sm">{text || '(nothing)'}</pre>
    </Section>
  )
}

export default function Summarize() {
  const [mode, setMode] = useUrlState('mode', 'summarize')
  const [list, setList] = useState('10.0.0.0/24\n10.0.1.0/24\n10.0.2.0/23\n10.0.4.0/24')
  const [range, setRange] = useUrlState('range', '10.0.0.10-10.0.0.100')
  const [from, setFrom] = useState('10.20.0.0/16')
  const [remove, setRemove] = useState('10.20.0.0/24\n10.20.4.0/22\n10.20.128.0/17')

  return (
    <ToolPage
      title="Summarize and set operations"
      description="Merge a list into the fewest prefixes, turn a range into prefixes, subtract to find free space, or compare two lists."
    >
      <Segmented<Mode>
        aria-label="Operation"
        value={mode as Mode}
        onChange={setMode}
        options={[
          { value: 'summarize', label: 'Summarize' },
          { value: 'range', label: 'Range to CIDRs' },
          { value: 'subtract', label: 'Subtract' },
          { value: 'compare', label: 'Compare' },
        ]}
      />

      {mode === 'summarize' &&
        (() => {
          const { cidrs, invalid } = cidrsOf(list)
          const out = summarize(cidrs)
          return (
            <div className="grid gap-8 md:grid-cols-2">
              <div className="space-y-2">
                <ListInput id="list" label="Prefixes, addresses or ranges" value={list} onChange={setList} rows={12} />
                <InvalidList invalid={invalid} />
              </div>
              <Output title="Summarized" cidrs={out} note={`${cidrs.length} in, ${out.length} out. Covers exactly the same addresses.`} />
            </div>
          )
        })()}

      {mode === 'range' &&
        (() => {
          let out: Cidr[] = []
          let error: string | undefined
          try {
            out = rangeToCidrs(parseRange(range))
          } catch (e) {
            error = (e as Error).message
          }
          return (
            <div className="grid gap-8 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="range">Range (first-last)</Label>
                <Input id="range" className="font-mono" value={range} onChange={(e) => setRange(e.target.value)} aria-invalid={!!error} spellCheck={false} />
                {error && <ErrorText>{error}</ErrorText>}
              </div>
              <Output title="CIDRs" cidrs={out} note={`${out.length} prefixes cover the range exactly.`} />
            </div>
          )
        })()}

      {mode === 'subtract' &&
        (() => {
          const a = cidrsOf(from)
          const b = cidrsOf(remove)
          const out = subtract(a.cidrs, b.cidrs)
          return (
            <div className="grid gap-8 md:grid-cols-3">
              <div className="space-y-2">
                <ListInput id="from" label="Address space" value={from} onChange={setFrom} />
                <InvalidList invalid={a.invalid} />
              </div>
              <div className="space-y-2">
                <ListInput id="remove" label="In use (subtract these)" value={remove} onChange={setRemove} />
                <InvalidList invalid={b.invalid} />
              </div>
              <Output title="Free space" cidrs={out} />
            </div>
          )
        })()}
      {mode === 'compare' && <CompareLists />}
    </ToolPage>
  )
}
