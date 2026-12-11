import { Fragment, useEffect, useEffectEvent, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ArrowDown, ArrowRight } from 'lucide-react'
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
import { api } from '@/lib/online'
import { useRunRequest, useUrlState } from '@/lib/use-url-state'
import { Tip } from '@/components/ui/tooltip'
import { useRequest } from '@/lib/use-request'
import { Pending, Spinner, Stale } from '@/components/pending'

const STATUS_TEXT: Record<TraceResponse['status'], string> = {
  ok: 'Resolved',
  nxdomain: 'Does not exist (NXDOMAIN)',
  nodata: 'No records of this type',
  error: 'Failed',
}

const linkClass = 'underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground'
const whatIsHref = (ip: string) => `/what-is?${new URLSearchParams({ ip, lookup: '1' })}`
const traceHref = (name: string, type?: string) => `/dns?${new URLSearchParams({ name: name.replace(/\.$/, ''), ...(type ? { type } : {}), run: '1' })}`

/** Addresses open in IP lookup (with the online lookups); names that point elsewhere trace onward. */
function RecordData({ r }: { r: DnsRecord }) {
  if (r.type === 'A' || r.type === 'AAAA') {
    return (
      <Tip content={`Look up ${r.data} in IP lookup`}>
        <Link className={linkClass} to={whatIsHref(r.data)}>
          {r.data}
        </Link>
      </Tip>
    )
  }
  if (r.type === 'CNAME' || r.type === 'NS' || r.type === 'PTR') {
    return (
      <Tip content={`Trace ${r.data}`}>
        <Link className={linkClass} to={traceHref(r.data)}>
          {r.data}
        </Link>
      </Tip>
    )
  }
  const mx = r.type === 'MX' ? /^(\d+) (\S+)$/.exec(r.data) : null
  if (mx) {
    return (
      <>
        {mx[1]}{' '}
        <Tip content={`Trace ${mx[2]}`}>
          <Link className={linkClass} to={traceHref(mx[2]!)}>
            {mx[2]}
          </Link>
        </Tip>
      </>
    )
  }
  return <>{r.data}</>
}

function Records({ records }: { records: DnsRecord[] }) {
  return (
    <ul className="space-y-0.5 font-mono text-xs">
      {records.map((r, i) => (
        <li key={i} className="break-all">
          <span className="text-muted-foreground">{r.name}</span> {r.ttl} {r.type}{' '}
          <span className="text-foreground">
            <RecordData r={r} />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The answer's addresses as buttons: one click, or Tab and Enter, to look each one up. */
function AnswerAddresses({ records }: { records: DnsRecord[] }) {
  const ips = [...new Set(records.filter((r) => r.type === 'A' || r.type === 'AAAA').map((r) => r.data))]
  if (ips.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Look up {ips.length === 1 ? 'this address' : 'an address'}:</span>
      {ips.map((ip) => (
        <Link
          key={ip}
          to={whatIsHref(ip)}
          className="inline-flex items-center gap-1.5 rounded-md border border-l-[3px] border-l-(--pair-blue) px-2 py-1 font-mono text-xs hover:bg-accent"
        >
          {ip}
          <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
        </Link>
      ))}
    </div>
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

function TraceForm({ name, type, run: runToken }: { name: string; type: DnsType; run?: string }) {
  const request = useRequest<TraceResponse>()
  const { result, error, busy } = request

  const addr = tryParseIp(name.trim())
  const sentName = addr ? toReverseDns(addr) : name.trim().replace(/\.$/, '')

  const trace = async () => {
    if (!name.trim()) return
    await request.run((signal) => api.trace({ name: name.trim(), type }, signal))
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void trace()
  }

  // A link with ?run=1 starts the trace.
  const start = useEffectEvent(() => {
    if (!busy) void trace()
  })
  useEffect(() => {
    // Starting a request to the lookup server is the outside effect; its state updates follow from it.
    // oxlint-disable-next-line react/set-state-in-effect
    if (runToken) start()
  }, [runToken])

  return (
    <>
      <form id="dns-trace" onSubmit={submit} className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy && <Spinner />}
          {busy ? 'Tracing…' : 'Trace'}
        </Button>
        <Muted>
          Sends <span className="font-mono text-foreground">{sentName || '…'}</span> to {PROVIDERS.dns.to.charAt(0).toLowerCase() + PROVIDERS.dns.to.slice(1)}.
        </Muted>
      </form>
      {busy && (
        <Pending
          label={`Tracing ${sentName} (${type}) from the root down`}
          hints={[{ after: 4, text: 'Every server on the way is asked in turn; one that doesn’t answer costs 2 s per try before the next is asked.' }]}
          onStop={request.stop}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}

      {result && (
        <Stale busy={busy}>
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
              <AnswerAddresses records={result.answers} />
            </Section>
            <Section title="Every query, in order">
              <Muted>Each server is asked without recursion, as dig +trace does. Indented rows find a name server's own address first.</Muted>
              <Steps steps={result.steps} />
            </Section>
            <CallLog calls={result.calls} />
          </div>
        </Stale>
      )}
    </>
  )
}

export default function DnsTrace() {
  const [name, setName] = useUrlState('name', 'www.microsoft.com')
  const [type, setType] = useUrlState('type', 'A')
  const [run, , clearRun] = useRunRequest('run')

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
            onChange={(e) => {
              setName(e.target.value)
              clearRun()
            }}
            spellCheck={false}
            autoCapitalize="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="type">Type</Label>
          <NativeSelect
            id="type"
            form="dns-trace"
            value={type}
            onChange={(e) => {
              setType(e.target.value)
              clearRun()
            }}
            disabled={!!tryParseIp(name.trim())}
          >
            {DNS_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <OnlineGate providers={['dns']}>
        {(status) =>
          status.providers.find((p) => p.id === 'dns')?.enabled ? (
            <TraceForm name={name} type={(tryParseIp(name.trim()) ? 'PTR' : type) as DnsType} run={run} />
          ) : (
            <Muted>DNS lookups are turned off on this lookup server.</Muted>
          )
        }
      </OnlineGate>
    </ToolPage>
  )
}
