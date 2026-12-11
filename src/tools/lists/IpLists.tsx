import { useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CopyButton } from '@/components/copy-button'
import { Segmented } from '@/components/segmented'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { formatCidr, formatListCidr, parseCidrDetailed, parseIpList, subtract, summarize, uniqueSortedCidrs, type Cidr } from '@/core/ip'
import { findOverlaps, overlapping, type LabeledCidr } from '@/core/analyze/overlaps'
import { useUrlState } from '@/lib/use-url-state'
import { CompareLists } from './CompareLists'
import { InvalidList, ListInput } from './list-input'

type Mode = 'clean' | 'summarize' | 'overlap' | 'subtract' | 'compare'
const LIST_MODES: Mode[] = ['clean', 'summarize', 'overlap', 'subtract', 'compare']

/** Works for every one-list mode: labels for the overlap check, a range and a bare host for the cleaner. */
const EXAMPLE = `hub          10.100.0.0/16
spoke1       10.101.0.0/16
spoke2       10.102.0.0/16
fw-subnet    10.100.1.0/26
branch       192.168.10.0/24, 192.168.11.5
on-prem      10.0.0.1 - 10.0.0.30
spoke1-dupe  10.101.0.0/16`

type Separator = 'newline' | 'comma' | 'space'
const SEPARATORS: Record<Separator, string> = { newline: '\n', comma: ', ', space: ' ' }

function cidrsOf(text: string) {
  const parsed = parseIpList(text)
  return { cidrs: parsed.entries.flatMap((e) => e.cidrs), invalid: parsed.invalid }
}

function Output({ title, text, note, actions }: { title: string; text: string; note?: string; actions?: ReactNode }) {
  return (
    <Section
      title={title}
      actions={
        <>
          {actions}
          <CopyButton text={text} />
        </>
      }
    >
      {note && <Muted>{note}</Muted>}
      <pre className="max-h-[26rem] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-sm whitespace-pre-wrap">{text || '(nothing)'}</pre>
    </Section>
  )
}

/** Pulls every address, prefix and range out of the text; validates, deduplicates and sorts them. */
function Clean({ list }: { list: string }) {
  const [separator, setSeparator] = useUrlState('sep', 'newline')
  const [bareHosts, setBareHosts] = useUrlState('bare', 'yes')
  const parsed = parseIpList(list)
  const unique = uniqueSortedCidrs(parsed.entries)
  const out = unique.map((c) => formatListCidr(c, bareHosts === 'yes')).join(SEPARATORS[separator as Separator])
  const hostBits = parsed.entries.filter((e) => e.hostBitsSet)
  const total = parsed.entries.reduce((n, e) => n + e.cidrs.length, 0)
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <Segmented<Separator>
          aria-label="Separator"
          value={separator as Separator}
          onChange={setSeparator}
          options={[
            { value: 'newline', label: 'Lines' },
            { value: 'comma', label: 'Commas' },
            { value: 'space', label: 'Spaces' },
          ]}
        />
        <Segmented
          aria-label="Single hosts"
          value={bareHosts}
          onChange={setBareHosts}
          options={[
            { value: 'yes', label: '10.0.0.1' },
            { value: 'no', label: '10.0.0.1/32' },
          ]}
        />
      </div>
      <Output title="Clean list" text={out} note={`${parsed.entries.length} found, ${total - unique.length} duplicates removed, ${unique.length} out.`} />
      {(parsed.invalid.length > 0 || hostBits.length > 0 || parsed.ignored.length > 0) && (
        <Section title="Notes">
          {parsed.invalid.map((i) => (
            <ErrorText key={i.text}>Skipped {i.reason}</ErrorText>
          ))}
          {hostBits.map((e) => (
            <Muted key={e.text}>
              {e.text} has host bits set; read as {formatListCidr(e.cidrs[0]!, false)}.
            </Muted>
          ))}
          {parsed.ignored.length > 0 && <Muted>Ignored words: {parsed.ignored.join(' ')}</Muted>}
        </Section>
      )}
    </div>
  )
}

function Summarize({ list }: { list: string }) {
  const { cidrs, invalid } = cidrsOf(list)
  const out = summarize(cidrs)
  return (
    <div className="space-y-2">
      <Output title="Summarized" text={out.map(formatCidr).join('\n')} note={`${cidrs.length} in, ${out.length} out. Covers exactly the same addresses.`} />
      <InvalidList invalid={invalid} />
    </div>
  )
}

/** One prefix per line, with an optional label in the other words on the line. */
function parseLabeled(text: string) {
  const items: LabeledCidr[] = []
  const invalid: string[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    const parsed = parseIpList(line)
    parsed.invalid.forEach((x) => invalid.push(`Line ${i + 1}: ${x.reason}`))
    const label = parsed.ignored.join(' ')
    for (const e of parsed.entries) {
      for (const cidr of e.cidrs) items.push({ label: label || e.text, cidr })
    }
  })
  return { items, invalid }
}

const RELATION_TEXT = { equal: 'same prefix', inside: 'inside it', contains: 'contains it' } as const

function Overlaps({ list }: { list: string }) {
  const [query, setQuery] = useUrlState('q', '10.100.1.4')
  const { items, invalid } = parseLabeled(list)
  let queryError: string | undefined
  let matches: ReturnType<typeof overlapping> = []
  try {
    if (query.trim()) matches = overlapping(items, parseCidrDetailed(query).cidr)
  } catch (e) {
    queryError = (e as Error).message
  }
  const pairs = findOverlaps(items)
  return (
    <div className="space-y-8">
      {invalid.map((m) => (
        <ErrorText key={m}>{m}</ErrorText>
      ))}
      <Section title="Is this in the list?">
        <div className="max-w-sm space-y-2">
          <Label htmlFor="q">Address or prefix</Label>
          <Input id="q" className="font-mono" value={query} onChange={(e) => setQuery(e.target.value)} aria-invalid={!!queryError} spellCheck={false} />
          {queryError && <ErrorText>{queryError}</ErrorText>}
        </div>
        {!queryError &&
          query.trim() &&
          (matches.length === 0 ? (
            <Muted>Not in any listed prefix.</Muted>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Label</TableHead>
                  <TableHead>Prefix</TableHead>
                  <TableHead>Relation</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {matches.map((m, i) => (
                  <TableRow key={i}>
                    <TableCell>{m.item.label}</TableCell>
                    <TableCell className="font-mono">{formatCidr(m.item.cidr)}</TableCell>
                    <TableCell>{RELATION_TEXT[m.relation]}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
      </Section>

      <Section title={`Overlaps in the list (${pairs.length})`}>
        {pairs.length === 0 ? (
          <Muted>No prefixes overlap.</Muted>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Wider</TableHead>
                <TableHead />
                <TableHead>Narrower</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pairs.map((p, i) => (
                <TableRow key={i}>
                  <TableCell>
                    {p.outer.label} <span className="font-mono text-muted-foreground">{formatCidr(p.outer.cidr)}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={p.relation === 'duplicate' ? 'destructive' : 'secondary'}>{p.relation === 'duplicate' ? 'duplicate' : 'contains'}</Badge>
                  </TableCell>
                  <TableCell>
                    {p.inner.label} <span className="font-mono text-muted-foreground">{formatCidr(p.inner.cidr)}</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
    </div>
  )
}

function Subtract() {
  const [from, setFrom] = useState('10.20.0.0/16')
  const [remove, setRemove] = useState('10.20.0.0/24\n10.20.4.0/22\n10.20.128.0/17')
  const a = cidrsOf(from)
  const b = cidrsOf(remove)
  const out: Cidr[] = subtract(a.cidrs, b.cidrs)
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
      <Output title="Free space" text={out.map(formatCidr).join('\n')} />
    </div>
  )
}

export default function IpLists() {
  const [mode, setMode] = useUrlState('mode', 'clean')
  // A list pasted on Home or in the command palette arrives as navigation state, never in the URL.
  const pasted = (useLocation().state as { text?: string } | null)?.text
  const [list, setList] = useState(pasted ?? EXAMPLE)
  const current: Mode = LIST_MODES.includes(mode as Mode) ? (mode as Mode) : 'clean'
  const oneList = current === 'clean' || current === 'summarize' || current === 'overlap'

  return (
    <ToolPage
      title="IP lists"
      description="Paste addresses, prefixes and ranges in any form. Clean them up, summarize them into the fewest prefixes, check what overlaps or whether an address is in the list, subtract to find free space, or compare two lists."
    >
      <Segmented<Mode>
        aria-label="What to do with the list"
        value={current}
        onChange={setMode}
        options={[
          { value: 'clean', label: 'Clean' },
          { value: 'summarize', label: 'Summarize' },
          { value: 'overlap', label: 'Contains and overlaps' },
          { value: 'subtract', label: 'Subtract' },
          { value: 'compare', label: 'Compare two lists' },
        ]}
      />

      {oneList && (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
          <div className="space-y-2">
            <ListInput id="list" label="List" value={list} onChange={setList} rows={16} />
            <Muted>Any mix of separators and extra words. For Contains and overlaps, the other words on a line become its label.</Muted>
          </div>
          {current === 'clean' && <Clean list={list} />}
          {current === 'summarize' && <Summarize list={list} />}
          {current === 'overlap' && <Overlaps list={list} />}
        </div>
      )}
      {current === 'subtract' && <Subtract />}
      {current === 'compare' && <CompareLists />}
    </ToolPage>
  )
}
