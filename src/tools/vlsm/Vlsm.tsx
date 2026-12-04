import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CopyButton } from '@/components/copy-button'
import { Segmented } from '@/components/segmented'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { formatCidr, formatIp, lastAddress, parseCidr, splitByPrefix, splitIntoCount, usableHosts, vlsm, type ReservationMode } from '@/core/ip'
import { useUrlState } from '@/lib/use-url-state'

type Mode = 'equal' | 'hosts'

const EXAMPLE_REQUESTS = `web 100
app 50
data 20
mgmt 10`

function parseRequests(text: string) {
  const requests: { name: string; hosts: bigint }[] = []
  const errors: string[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim()
    if (!t) return
    const m = /^(.*?)[\s,;:=]+(\d+)$/.exec(t) ?? /^(\d+)$/.exec(t)
    if (!m) {
      errors.push(`Line ${i + 1}: expected "name hosts", e.g. "web 120"`)
      return
    }
    const hosts = m[2] ?? m[1]!
    requests.push({ name: m[2] ? m[1]!.trim() : `subnet ${requests.length + 1}`, hosts: BigInt(hosts) })
  })
  return { requests, errors }
}

export default function Vlsm() {
  const [parentText, setParentText] = useUrlState('cidr', '10.20.0.0/24')
  const [mode, setMode] = useUrlState('mode', 'hosts')
  const [reservation, setReservation] = useUrlState('reserve', 'azure')
  const [splitBy, setSplitBy] = useUrlState('split', '/26')
  const [requestText, setRequestText] = useState(EXAMPLE_REQUESTS)

  let parent
  let parentError: string | undefined
  try {
    parent = parseCidr(parentText)
  } catch (e) {
    parentError = (e as Error).message
  }

  return (
    <ToolPage title="Subnetting and VLSM" description="Split a prefix into equal subnets, or size subnets by host count, largest first.">
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="parent">Parent prefix</Label>
          <Input
            id="parent"
            className="w-full font-mono sm:w-56"
            value={parentText}
            onChange={(e) => setParentText(e.target.value)}
            aria-invalid={!!parentError}
            spellCheck={false}
          />
        </div>
        <Segmented<Mode>
          aria-label="Split mode"
          value={mode as Mode}
          onChange={setMode}
          options={[
            { value: 'hosts', label: 'By host count' },
            { value: 'equal', label: 'Equal split' },
          ]}
        />
        <Segmented<ReservationMode>
          aria-label="Reserved addresses"
          value={reservation as ReservationMode}
          onChange={setReservation}
          options={[
            { value: 'azure', label: 'Azure (5 reserved)' },
            { value: 'classic', label: 'Classic (network + broadcast)' },
          ]}
        />
      </div>
      {parentError && <ErrorText>{parentError}</ErrorText>}

      {parent && mode === 'equal' && <EqualSplit parent={parent} splitBy={splitBy} setSplitBy={setSplitBy} reservation={reservation as ReservationMode} />}
      {parent && mode === 'hosts' && <ByHosts parent={parent} text={requestText} setText={setRequestText} reservation={reservation as ReservationMode} />}
    </ToolPage>
  )
}

function rangeText(c: ReturnType<typeof parseCidr>) {
  return `${formatIp({ version: c.version, value: c.network })} – ${formatIp(lastAddress(c))}`
}

function EqualSplit({
  parent,
  splitBy,
  setSplitBy,
  reservation,
}: {
  parent: ReturnType<typeof parseCidr>
  splitBy: string
  setSplitBy: (v: string) => void
  reservation: ReservationMode
}) {
  let result
  let error: string | undefined
  try {
    const t = splitBy.trim()
    if (t.startsWith('/')) result = splitByPrefix(parent, Number(t.slice(1)))
    else result = splitIntoCount(parent, Number(t))
  } catch (e) {
    error = (e as Error).message
  }

  return (
    <Section title="Equal split">
      <div className="space-y-2">
        <Label htmlFor="split">New prefix (/26) or number of subnets (4)</Label>
        <Input id="split" className="w-full font-mono sm:w-40" value={splitBy} onChange={(e) => setSplitBy(e.target.value)} aria-invalid={!!error} />
        {error && <ErrorText>{error}</ErrorText>}
      </div>
      {result && (
        <>
          <div className="flex items-center justify-between">
            <Muted>
              {result.total.toLocaleString()} subnets of /{result.newPrefix}, {usableHosts(parent.version, result.newPrefix, reservation).toLocaleString()}{' '}
              usable hosts each
              {result.total > BigInt(result.subnets.length) && ` (first ${result.subnets.length} shown)`}.
            </Muted>
            <CopyButton text={result.subnets.map(formatCidr).join('\n')} label="Copy list" />
          </div>
          <SubnetTable rows={result.subnets.map((s, i) => ({ key: String(i), name: `#${i + 1}`, cidr: s }))} />
        </>
      )}
    </Section>
  )
}

function ByHosts({
  parent,
  text,
  setText,
  reservation,
}: {
  parent: ReturnType<typeof parseCidr>
  text: string
  setText: (v: string) => void
  reservation: ReservationMode
}) {
  const { requests, errors } = parseRequests(text)
  let result
  let error: string | undefined
  try {
    result = vlsm(parent, requests, reservation)
  } catch (e) {
    error = (e as Error).message
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[18rem_1fr]">
      <Section title="Subnets needed">
        <Textarea
          className="font-mono"
          rows={10}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          aria-label="Subnets needed, one per line: name and host count"
        />
        <Muted>One per line: a name and the hosts it needs.</Muted>
        {errors.map((e) => (
          <ErrorText key={e}>{e}</ErrorText>
        ))}
      </Section>

      <Section
        title="Allocation"
        actions={result && <CopyButton text={result.allocations.map((a) => `${a.name}\t${formatCidr(a.subnet)}`).join('\n')} label="Copy" />}
      >
        {error && <ErrorText>{error}</ErrorText>}
        {result && (
          <>
            <SubnetTable
              rows={result.allocations.map((a) => ({ key: a.name + formatCidr(a.subnet), name: a.name, cidr: a.subnet, needed: a.hosts, usable: a.usable }))}
              showHosts
            />
            {result.unplaced.map((u) => (
              <ErrorText key={u.name}>
                {u.name} ({u.hosts.toString()} hosts) not placed: {u.reason}.
              </ErrorText>
            ))}
            {result.free.length > 0 && (
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">Free space left</p>
                <p className="font-mono text-sm">{result.free.map(formatCidr).join(', ')}</p>
              </div>
            )}
          </>
        )}
      </Section>
    </div>
  )
}

function SubnetTable({
  rows,
  showHosts,
}: {
  rows: { key: string; name: string; cidr: ReturnType<typeof parseCidr>; needed?: bigint; usable?: bigint }[]
  showHosts?: boolean
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Prefix</TableHead>
          <TableHead>Range</TableHead>
          {showHosts && <TableHead className="text-right">Needed</TableHead>}
          {showHosts && <TableHead className="text-right">Usable</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key}>
            <TableCell>{r.name}</TableCell>
            <TableCell className="font-mono">{formatCidr(r.cidr)}</TableCell>
            <TableCell className="font-mono text-muted-foreground">{rangeText(r.cidr)}</TableCell>
            {showHosts && <TableCell className="text-right font-mono">{r.needed?.toLocaleString()}</TableCell>}
            {showHosts && <TableCell className="text-right font-mono">{r.usable?.toLocaleString()}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
