import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { formatCidr, parseCidrDetailed, parseIpList } from '@/core/ip'
import { findOverlaps, overlapping, type LabeledCidr } from '@/core/analyze/overlaps'
import { useUrlState } from '@/lib/use-url-state'

const EXAMPLE = `hub          10.100.0.0/16
spoke1       10.101.0.0/16
spoke2       10.102.0.0/16
fw-subnet    10.100.1.0/26
on-prem      10.0.0.0/8
branch       192.168.10.0/24
spoke1-dupe  10.101.0.0/16`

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

export default function Overlap() {
  const [text, setText] = useState(EXAMPLE)
  const [query, setQuery] = useUrlState('q', '10.100.1.4')
  const { items, invalid } = parseLabeled(text)

  let queryError: string | undefined
  let matches: ReturnType<typeof overlapping> = []
  try {
    if (query.trim()) matches = overlapping(items, parseCidrDetailed(query).cidr)
  } catch (e) {
    queryError = (e as Error).message
  }
  const pairs = findOverlaps(items)

  return (
    <ToolPage title="Contains and overlap" description="Check whether an address or prefix falls in a list, and find the prefixes in a list that overlap.">
      <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
        <Section title="List">
          <Textarea
            className="font-mono"
            rows={14}
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            aria-label="Prefixes, one per line with an optional label"
          />
          <Muted>One prefix per line. Other words on the line become its label.</Muted>
          {invalid.map((m) => (
            <ErrorText key={m}>{m}</ErrorText>
          ))}
        </Section>

        <div className="space-y-8">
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
                        <Badge variant={p.relation === 'duplicate' ? 'destructive' : 'secondary'}>
                          {p.relation === 'duplicate' ? 'duplicate' : 'contains'}
                        </Badge>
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
      </div>
    </ToolPage>
  )
}
