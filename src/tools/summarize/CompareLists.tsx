import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CopyButton } from '@/components/copy-button'
import { Muted, Section } from '@/components/tool-page'
import { findTag, prefixList, serviceTagData, type ServiceTagData } from '@/core/azure/service-tags'
import { addressCount, compareLists, formatCidr, parseIpList, type Cidr, type Coverage, type EntryChange } from '@/core/ip'
import { useStoredServiceTags } from '@/lib/service-tag-store'
import { InvalidList, ListInput } from './lists'

const REMOVED: Record<Coverage, string> = { none: 'gone', part: 'narrowed: B covers part of it', all: 'still covered by B, written differently' }
const ADDED: Record<Coverage, string> = { none: 'new', part: 'widened: A covered part of it', all: 'already covered by A, written differently' }

const count = (n: bigint) => n.toLocaleString('en-US')

/** A list's size, IPv4 in addresses and IPv6 in /64s: one number for both would mean nothing. */
function size(list: readonly Cidr[]): string {
  const v4 = addressCount(list.filter((c) => c.version === 4))
  const v6 = addressCount(list.filter((c) => c.version === 6))
  const parts = []
  if (v4 || !v6) parts.push(`${count(v4)} IPv4 ${v4 === 1n ? 'address' : 'addresses'}`)
  if (v6) parts.push(v6 >= 1n << 64n ? `${count(v6 >> 64n)} IPv6 /64${v6 >> 64n === 1n ? '' : 's'}` : `${count(v6)} IPv6 addresses`)
  return parts.join(' and ')
}

/** Fills a list from a service tag, when a service tag list is loaded on Service tag lookup. */
function FromTag({ id, data, onFill }: { id: string; data: ServiceTagData; onFill: (text: string) => void }) {
  const [name, setName] = useState('')
  const tag = name.trim() ? findTag(data, name.trim()) : undefined
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (tag) onFill(prefixList(tag))
      }}
    >
      <Input
        list="compare-tags"
        aria-label={`Service tag for list ${id}`}
        className="h-8 font-mono text-xs"
        placeholder="or fill from a service tag…"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button type="submit" size="sm" variant="outline" disabled={!tag}>
        Use
      </Button>
    </form>
  )
}

function Addresses({ title, cidrs, note }: { title: string; cidrs: Cidr[]; note: string }) {
  const text = cidrs.map(formatCidr).join('\n')
  return (
    <Section title={title} actions={<CopyButton text={text} />}>
      <Muted>{note}</Muted>
      <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-sm">{text || '(nothing)'}</pre>
    </Section>
  )
}

function Changes({ removed, added }: { removed: EntryChange[]; added: EntryChange[] }) {
  if (!removed.length && !added.length) return null
  const rows = [...removed.map((e) => ({ ...e, side: 'A' as const })), ...added.map((e) => ({ ...e, side: 'B' as const }))]
  return (
    <Section title="Entries that differ as written">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Prefix</TableHead>
            <TableHead>Only in</TableHead>
            <TableHead>What happened to its addresses</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.side + formatCidr(r.cidr)}>
              <TableCell className="font-mono">{formatCidr(r.cidr)}</TableCell>
              <TableCell>{r.side}</TableCell>
              <TableCell className={r.coverage === 'all' ? 'text-muted-foreground' : undefined}>{(r.side === 'A' ? REMOVED : ADDED)[r.coverage]}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  )
}
export function CompareLists() {
  const [a, setA] = useState('10.0.0.0/24\n10.0.1.0/24\n10.0.2.0/24\n192.0.2.0/24')
  const [b, setB] = useState('10.0.0.0/23\n10.0.3.0/24\n192.0.2.0/25')
  const { stored } = useStoredServiceTags()
  const tags = useMemo(() => (stored ? serviceTagData(stored.file) : undefined), [stored])

  const pa = parseIpList(a)
  const pb = parseIpList(b)
  const listA = pa.entries.flatMap((e) => e.cidrs)
  const listB = pb.entries.flatMap((e) => e.cidrs)
  const c = compareLists(listA, listB)
  const identical = c.sameAddresses && !c.removed.length && !c.added.length

  return (
    <div className="space-y-8">
      <div className="grid gap-8 md:grid-cols-2">
        {(
          [
            ['A', a, setA, pa],
            ['B', b, setB, pb],
          ] as const
        ).map(([id, value, set, parsed]) => (
          <div key={id} className="space-y-2">
            <ListInput id={`list-${id}`} label={`List ${id}`} value={value} onChange={set} rows={10} />
            {tags && <FromTag id={id} data={tags} onFill={set} />}
            <InvalidList invalid={parsed.invalid} />
          </div>
        ))}
      </div>
      {tags && (
        <datalist id="compare-tags">
          {tags.tags.map((t) => (
            <option key={t.name} value={t.name}>
              {t.region ?? 'global'}
            </option>
          ))}
        </datalist>
      )}

      <p className="text-sm">
        A covers {size(listA)}; B {size(listB)}.{' '}
        {identical ? (
          <strong>The lists are identical.</strong>
        ) : c.sameAddresses ? (
          <strong>Both cover exactly the same addresses, written differently.</strong>
        ) : (
          <>
            Only in A: {size(c.onlyA)}. Only in B: {size(c.onlyB)}. In both: {size(c.both)}.
          </>
        )}
      </p>

      {!c.sameAddresses && (
        <div className="grid gap-8 md:grid-cols-3">
          <Addresses title="Only in A" cidrs={c.onlyA} note="Removed, if B is the newer list." />
          <Addresses title="Only in B" cidrs={c.onlyB} note="Added, if B is the newer list." />
          <Addresses title="In both" cidrs={c.both} note="Summarized." />
        </div>
      )}
      <Changes removed={c.removed} added={c.added} />
      {!tags && <Muted>To compare against a service tag, load the tag list on Service tag lookup first.</Muted>}
    </div>
  )
}
