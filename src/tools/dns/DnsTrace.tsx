import { Fragment, useState, type FormEvent } from 'react'
import { ArrowDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { NativeSelect } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CallLog, OnlineGate } from '@/components/online'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { DNS_TYPES, PROVIDERS, type DnsRecord, type DnsType, type TraceResponse, type TraceStep } from '@/core/online/api'
import { tryParseIp, toReverseDns } from '@/core/ip'
import { apiPost } from '@/lib/online'
import { useUrlState } from '@/lib/use-url-state'

const STATUS_TEXT: Record<TraceResponse['status'], string> = {
  ok: 'Resolved',
  nxdomain: 'Does not exist (NXDOMAIN)',
  nodata: 'No records of this type',
  error: 'Failed',
}

function Records({ records }: { records: DnsRecord[] }) {
  return (
    <ul className="space-y-0.5 font-mono text-xs">
      {records.map((r, i) => (
        <li key={i} className="break-all">
          <span className="text-muted-foreground">{r.name}</span> {r.ttl} {r.type} <span className="text-foreground">{r.data}</span>
        </li>
      ))}
    </ul>
  )
}

function Outcome({ step }: { step: TraceStep }) {
  switch (step.outcome) {
    case 'referral': {
      const r = step.referral!
      return (
        <details>
          <summary className="cursor-pointer">
            Referral to <span className="font-mono">{r.zone}</span>{' '}
            <span className="text-muted-foreground">
              ({r.nameservers.length} name servers, {r.glue.length} with addresses)
            </span>
          </summary>
          <ul className="mt-1 font-mono text-xs text-muted-foreground">
            {r.nameservers.map((ns) => (
              <li key={ns}>
                {ns}{' '}
                {r.glue
                  .filter((g) => g.name === ns)
                  .map((g) => g.ip)
                  .join(', ')}
              </li>
            ))}
          </ul>
        </details>
      )
    }
    case 'cname':
      return (
        <div className="space-y-1">
          <span>Alias (CNAME)</span>
          <Records records={step.answers} />
        </div>
      )
    case 'answer':
      return (
        <div className="space-y-1">
          <span className="font-medium">Answer</span>
          <Records records={step.answers} />
        </div>
      )
    case 'nxdomain':
      return <span className="text-destructive">Name does not exist (NXDOMAIN)</span>
    case 'nodata':
      return <span>Name exists, but has no records of this type</span>
    case 'error':
      return <span className="text-destructive">{step.error}</span>
  }
}

function Steps({ steps }: { steps: TraceStep[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-8">#</TableHead>
          <TableHead>Asked</TableHead>
          <TableHead>As authority for</TableHead>
          <TableHead>Question</TableHead>
          <TableHead>Result</TableHead>
          <TableHead className="text-right">ms</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {steps.map((s, i) => (
          <Fragment key={i}>
            {s.purpose && (
              <TableRow className="hover:bg-transparent">
                <TableCell />
                <TableCell colSpan={5} className="pt-3 text-xs text-muted-foreground italic" style={{ paddingLeft: `${s.depth * 1.25 + 0.5}rem` }}>
                  {s.purpose}
                </TableCell>
              </TableRow>
            )}
            <TableRow className="align-top">
              <TableCell className="font-mono text-muted-foreground">{i + 1}</TableCell>
              <TableCell style={{ paddingLeft: `${s.depth * 1.25 + 0.5}rem` }}>
                <span className="block">{s.server.name ? `${s.server.name.replace(/\.$/, '')}.` : 'name server'}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {s.server.ip}
                  {s.protocol === 'tcp' && ' · TCP'}
                </span>
              </TableCell>
              <TableCell className="font-mono">{s.zone}</TableCell>
              <TableCell className="font-mono text-xs">
                {s.question.name} {s.question.type}
              </TableCell>
              <TableCell className="whitespace-normal">
                <Outcome step={s} />
              </TableCell>
              <TableCell className="text-right font-mono">{s.ms}</TableCell>
            </TableRow>
          </Fragment>
        ))}
      </TableBody>
    </Table>
  )
}

function Chain({ r }: { r: TraceResponse }) {
  const names = [r.question.name, ...r.chain.map((c) => c.target)]
  return (
    <ol className="space-y-1">
      {names.map((n, i) => (
        <li key={n} className="space-y-1">
          <span className="font-mono text-sm">{n}</span>
          {r.chain[i] && (
            <span className="flex items-center gap-2 pl-2 text-xs text-muted-foreground">
              <ArrowDown className="size-3.5" aria-hidden /> CNAME, TTL {r.chain[i].ttl} s
            </span>
          )}
        </li>
      ))}
      {r.answers.length > 0 && (
        <li className="pt-1">
          <span className="flex items-center gap-2 pl-2 text-xs text-muted-foreground">
            <ArrowDown className="size-3.5" aria-hidden /> {r.question.type}
          </span>
          <Records records={r.answers} />
        </li>
      )}
    </ol>
  )
}

function TraceForm({ name, type }: { name: string; type: DnsType }) {
  const [result, setResult] = useState<TraceResponse>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const addr = tryParseIp(name.trim())
  const sentName = addr ? toReverseDns(addr) : name.trim().replace(/\.$/, '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError(undefined)
    try {
      setResult(await apiPost<TraceResponse>('/api/dns/trace', { name: name.trim(), type }))
    } catch (err) {
      setResult(undefined)
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <form id="dns-trace" onSubmit={submit} className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? 'Tracing…' : 'Trace'}
        </Button>
        <Muted>
          Sends <span className="font-mono text-foreground">{sentName || '…'}</span> to {PROVIDERS.dns.to.charAt(0).toLowerCase() + PROVIDERS.dns.to.slice(1)}.
        </Muted>
      </form>
      {error && <ErrorText>{error}</ErrorText>}

      {result && (
        <div className="space-y-8">
          <Section title="Result">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant={result.status === 'ok' ? 'default' : 'outline'}>{STATUS_TEXT[result.status]}</Badge>
              <span className="text-muted-foreground">
                {result.steps.length} queries in {result.ms} ms, starting at the root
              </span>
            </div>
            {result.error && <ErrorText>{result.error}</ErrorText>}
            <Chain r={result} />
          </Section>
          <Section title="Every query, in order">
            <Muted>Each server is asked without recursion, as dig +trace does. Indented rows find a name server's own address first.</Muted>
            <Steps steps={result.steps} />
          </Section>
          <CallLog calls={result.calls} />
        </div>
      )}
    </>
  )
}

export default function DnsTrace() {
  const [name, setName] = useUrlState('name', 'www.microsoft.com')
  const [type, setType] = useUrlState('type', 'A')

  return (
    <ToolPage
      title="DNS trace"
      description="Resolve a name from the root down, like dig +trace: every referral, every CNAME step and the server that gave the final answer. An IP address is looked up as its PTR name."
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="name">Name or IP address</Label>
          <Input
            id="name"
            form="dns-trace"
            className="w-full font-mono sm:w-80"
            value={name}
            onChange={(e) => setName(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="type">Type</Label>
          <NativeSelect id="type" value={type} onChange={(e) => setType(e.target.value)} disabled={!!tryParseIp(name.trim())}>
            {DNS_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <OnlineGate providers={['dns']}>
        {(status) =>
          status.providers.find((p) => p.id === 'dns')?.enabled ? (
            <TraceForm name={name} type={(tryParseIp(name.trim()) ? 'PTR' : type) as DnsType} />
          ) : (
            <Muted>DNS lookups are turned off on this lookup server.</Muted>
          )
        }
      </OnlineGate>
    </ToolPage>
  )
}
