import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tip } from '@/components/ui/tooltip'
import { CallLog, OnlineGate } from '@/components/online'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { parseHostPort } from '@/core/net/host-port'
import { parsePortList, tcpServiceName } from '@/core/net/ports'
import { MAX_PORTS_PER_CHECK, PROVIDERS, type PortCheckResponse, type PortResult } from '@/core/online/api'
import { api, useOnlineLookups } from '@/lib/online'
import { useRunRequest, useUrlState } from '@/lib/use-url-state'
import { useRequest } from '@/lib/use-request'
import { Pending, Spinner, Stale } from '@/components/pending'

const PRESETS: { label: string; ports: string }[] = [
  { label: 'Web', ports: '80, 443' },
  { label: 'Remote admin', ports: '22, 3389, 5985, 5986' },
  { label: 'Mail', ports: '25, 465, 587, 993, 995' },
  { label: 'VPN', ports: '443, 1194, 1723' },
  { label: 'Databases', ports: '1433, 3306, 5432, 6379' },
]

const STATE: Record<PortResult['state'], { text: string; variant: 'default' | 'secondary' | 'outline' | 'destructive'; meaning: string }> = {
  open: { text: 'Open', variant: 'default', meaning: 'Something accepted the TCP connection.' },
  closed: { text: 'Closed', variant: 'secondary', meaning: 'The host answered, but nothing listens on this port (connection refused).' },
  filtered: { text: 'Filtered', variant: 'outline', meaning: 'No answer at all: a firewall drops the traffic, or the host is offline.' },
  error: { text: 'Error', variant: 'destructive', meaning: "The check couldn't run." },
}

const TLS_PORTS = new Set([443, 465, 636, 853, 993, 995, 5986, 6380, 8443, 9093])

function Results({ r }: { r: PortCheckResponse }) {
  return (
    <div className="space-y-8">
      <Section title={r.address ? `Results for ${r.host === r.address ? r.address : `${r.host} (${r.address})`}` : 'Result'}>
        {r.status === 'error' ? (
          <ErrorText>{r.error}</ErrorText>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Port</TableHead>
                <TableHead>Usually</TableHead>
                <TableHead>State</TableHead>
                <TableHead>ms</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.ports.map((p) => (
                <TableRow key={p.port}>
                  <TableCell className="font-mono">{p.port}</TableCell>
                  <TableCell>{tcpServiceName(p.port) ?? '—'}</TableCell>
                  <TableCell>
                    <Tip content={p.detail ? `${STATE[p.state].meaning} ${p.state === 'error' ? p.detail : ''}`.trim() : STATE[p.state].meaning}>
                      <Badge variant={STATE[p.state].variant} tabIndex={0}>
                        {STATE[p.state].text}
                      </Badge>
                    </Tip>
                  </TableCell>
                  <TableCell className="font-mono text-muted-foreground">{p.ms}</TableCell>
                  <TableCell>
                    {p.state === 'open' && TLS_PORTS.has(p.port) && (
                      <Link
                        className="text-sm underline"
                        to={`/certificates?${new URLSearchParams({ mode: 'site', host: r.host, port: String(p.port), run: '1' })}`}
                      >
                        Read its certificate
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      <CallLog calls={r.calls} />
    </div>
  )
}

function CheckForm({ host, ports, run: runToken }: { host?: string; ports: number[]; run?: string }) {
  const request = useRequest<PortCheckResponse>()
  const { result, error, busy } = request
  const ready = !!host && ports.length > 0 && ports.length <= MAX_PORTS_PER_CHECK
  const check = async () => {
    if (!ready) return
    await request.run((signal) => api.ports({ host, ports }, signal))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void check()
  }
  // Once per request, also when React runs the effect twice in development: checks are rate-limited.
  const handled = useRef<string>(undefined)
  const start = useEffectEvent(() => {
    if (busy || handled.current === runToken) return
    handled.current = runToken
    void check()
  })
  useEffect(() => {
    // Starting a request to the lookup server is the outside effect; its state updates follow from it.
    // oxlint-disable-next-line react/set-state-in-effect
    if (runToken) start()
  }, [runToken])
  return (
    <>
      <form id="port-check" onSubmit={submit} className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !ready}>
          {busy && <Spinner />}
          {busy ? 'Checking…' : 'Check ports'}
        </Button>
        <Muted>
          {ready ? (
            <>
              Tries a TCP connection to {ports.length} port{ports.length === 1 ? '' : 's'} on <span className="font-mono text-foreground">{host}</span> from the
              lookup server, then closes it; no data is sent.
            </>
          ) : (
            `Enter a host and 1 to ${MAX_PORTS_PER_CHECK} ports.`
          )}
        </Muted>
      </form>
      {busy && (
        <Pending
          label={`Connecting to ${host} from the lookup server:`}
          items={ports.length <= 12 ? ports.map(String) : [`${ports.length} ports`]}
          hints={[{ after: 2, text: 'A port that answers nothing (filtered) is given up on after 3 s; the ports are tried together.' }]}
          onStop={request.stop}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {result && (
        <Stale busy={busy}>
          <Results r={result} />
        </Stale>
      )}
    </>
  )
}

export default function PortChecker() {
  const [hostText, setHostText] = useUrlState('host', '')
  const [portsText, setPortsText] = useUrlState('ports', '80, 443')
  const [run, , clearRun] = useRunRequest('run')
  const online = useOnlineLookups()
  const [me, setMe] = useState<{ busy?: boolean; error?: string }>({})
  const host = parseHostPort(hostText)?.host
  const { ports, invalid } = parsePortList(portsText)

  const fillMyIp = async () => {
    setMe({ busy: true })
    try {
      setHostText((await api.whoami()).ip)
      clearRun()
      setMe({})
    } catch (e) {
      setMe({ error: (e as Error).message })
    }
  }

  return (
    <ToolPage
      title="Port check"
      description="Is a TCP port reachable from the internet? The lookup server tries to connect to each port and reports open, closed or filtered. Useful to check your own firewall or port forward: use My IP, then check from outside."
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="host">Host name or public address</Label>
          <div className="flex gap-2">
            <Input
              id="host"
              form="port-check"
              className="w-full font-mono sm:w-72"
              value={hostText}
              placeholder="www.example.com"
              onChange={(e) => {
                setHostText(e.target.value)
                clearRun()
              }}
              spellCheck={false}
              autoCapitalize="off"
            />
            <Tip
              content={
                online ? 'Fill in the address the lookup server sees you coming from.' : 'Needs the lookup server: turn on online lookups (bottom left) first.'
              }
            >
              <span className="shrink-0">
                <Button type="button" variant="outline" onClick={() => void fillMyIp()} disabled={!online || me.busy}>
                  {me.busy && <Spinner />}
                  {me.busy ? 'Asking…' : 'My IP'}
                </Button>
              </span>
            </Tip>
          </div>
        </div>
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="ports">TCP ports</Label>
          <Input
            id="ports"
            form="port-check"
            className="w-full font-mono sm:w-72"
            value={portsText}
            onChange={(e) => {
              setPortsText(e.target.value)
              clearRun()
            }}
            aria-invalid={invalid.length > 0 || ports.length > MAX_PORTS_PER_CHECK}
            aria-describedby="ports-hint"
            spellCheck={false}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Presets:</span>
        {PRESETS.map((p) => (
          <Button
            key={p.label}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setPortsText(p.ports)
              clearRun()
            }}
          >
            {p.label}
          </Button>
        ))}
      </div>
      <div id="ports-hint" className="space-y-1">
        {me.error && <ErrorText>{me.error}</ErrorText>}
        {invalid.length > 0 && <ErrorText>Not a port: {invalid.join(', ')}</ErrorText>}
        {ports.length > MAX_PORTS_PER_CHECK && (
          <ErrorText>
            {ports.length} ports; at most {MAX_PORTS_PER_CHECK} per check, so the lookup server can't be used as a port scanner.
          </ErrorText>
        )}
        <Muted>
          TCP only: UDP services usually don't answer an empty packet, so a UDP check can't tell open from filtered. The check runs from the lookup server's
          network, so it shows what the internet sees, not what your own network allows. A few checks per minute.
        </Muted>
      </div>

      <OnlineGate providers={['ports']}>
        {(status) =>
          status.providers.find((p) => p.id === 'ports')?.enabled ? (
            <CheckForm key={`${host}|${ports.join(',')}`} host={host} ports={ports} run={run} />
          ) : (
            <Muted>{PROVIDERS.ports.name}s are turned off on this lookup server.</Muted>
          )
        }
      </OnlineGate>
    </ToolPage>
  )
}
