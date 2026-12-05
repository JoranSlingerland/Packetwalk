import type { ReactNode } from 'react'
import { Globe, GlobeLock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PROVIDERS, type CallRecord, type ProviderId, type ProviderStatus, type StatusResponse } from '@/core/online/api'
import { setOnlineLookups, useApiStatus, useOnlineLookups } from '@/lib/online'
import { cn } from '@/lib/utils'

function ProviderTable({ ids }: { ids: ProviderId[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Lookup</TableHead>
          <TableHead>What is sent</TableHead>
          <TableHead>To whom</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ids.map((id) => (
          <TableRow key={id}>
            <TableCell className="align-top font-medium">{PROVIDERS[id].name}</TableCell>
            <TableCell className="align-top whitespace-normal">{PROVIDERS[id].sends}</TableCell>
            <TableCell className="align-top whitespace-normal text-muted-foreground">{PROVIDERS[id].to}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/**
 * Shows what online lookups would send where, and only renders its children
 * once the user has turned lookups on and the lookup server has answered.
 */
export function OnlineGate({ providers, children }: { providers: ProviderId[]; children: (status: StatusResponse) => ReactNode }) {
  const api = useApiStatus()

  if (api.state === 'off') {
    return (
      <div className="space-y-4 rounded-lg border border-dashed p-4">
        <div className="flex items-start gap-3">
          <GlobeLock className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="space-y-1 text-sm">
            <p className="font-medium">Online lookups are off</p>
            <p className="text-muted-foreground">
              Everything else in Packetwalk runs in this browser. These lookups need the internet: your browser sends the query to this site's lookup server,
              which asks the services below. Nothing is sent until you turn lookups on <em>and</em> press Look up, and each lookup lists every call it made.
            </p>
          </div>
        </div>
        <ProviderTable ids={providers} />
        <Button onClick={() => setOnlineLookups(true)}>Turn on online lookups</Button>
      </div>
    )
  }
  if (api.state === 'loading') return <p className="text-sm text-muted-foreground">Checking the lookup server…</p>
  if (api.state === 'unavailable') {
    return (
      <div className="space-y-2 rounded-lg border border-dashed p-4 text-sm">
        <p className="font-medium">No lookup server</p>
        <p className="text-muted-foreground">
          {api.error}. Online lookups need the optional <code>packetwalk-api</code> container next to this site; see the README.
        </p>
        <Button variant="outline" size="sm" onClick={() => setOnlineLookups(false)}>
          Turn online lookups off
        </Button>
      </div>
    )
  }
  return <>{children(api.status)}</>
}

/** One checkbox per provider, with what it sends and to whom. Turned-off providers say why. */
export function ProviderChecklist({
  ids,
  status,
  selected,
  onChange,
}: {
  ids: ProviderId[]
  status: StatusResponse
  selected: ProviderId[]
  onChange: (ids: ProviderId[]) => void
}) {
  const byId = new Map<ProviderId, ProviderStatus>(status.providers.map((p) => [p.id, p]))
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm text-muted-foreground">Pick what to look up. Each item says what leaves this browser, and who receives it.</legend>
      {ids.map((id) => {
        const s = byId.get(id)
        const enabled = !!s?.enabled
        const checked = enabled && selected.includes(id)
        return (
          <label key={id} className={cn('flex items-start gap-3 rounded-md border p-3 text-sm', enabled ? 'cursor-pointer' : 'opacity-60')}>
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              checked={checked}
              disabled={!enabled}
              onChange={(e) => onChange(e.target.checked ? [...selected, id] : selected.filter((x) => x !== id))}
            />
            <span className="space-y-0.5">
              <span className="block font-medium">
                {PROVIDERS[id].name}
                {s?.version && (
                  <Badge variant="secondary" className="ml-2 align-middle font-normal" title="Edition of the data on the lookup server">
                    {s.version}
                  </Badge>
                )}
              </span>
              <span className="block">
                <span className="text-muted-foreground">Sends: </span>
                {PROVIDERS[id].sends}
              </span>
              <span className="block">
                <span className="text-muted-foreground">To: </span>
                {PROVIDERS[id].to}
              </span>
              {!enabled && <span className="block text-muted-foreground italic">{s?.reason ?? 'Not offered by this server'}</span>}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

const PROTOCOL_TEXT: Record<CallRecord['protocol'], string> = { 'dns-udp': 'DNS/UDP', 'dns-tcp': 'DNS/TCP', https: 'HTTPS', local: 'On server' }

/** Every call the lookup server made for this result; folded away until opened. */
export function CallLog({ calls }: { calls: CallRecord[] }) {
  const hosts = new Set(calls.filter((c) => c.protocol !== 'local').map((c) => c.host))
  const failed = calls.filter((c) => !c.ok).length
  const cached = calls.filter((c) => c.cached).length
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">
        <span className="font-medium">Calls made: </span>
        <span className="text-muted-foreground">
          {calls.length} {calls.length === 1 ? 'call' : 'calls'} to {hosts.size} outside {hosts.size === 1 ? 'host' : 'hosts'}
          {calls.some((c) => c.protocol === 'local' && !c.cached) && ', plus the on-server database'}
          {cached > 0 && `, ${cached} answered from the server's cache`}
          {failed > 0 && `, ${failed} failed`}
        </span>
      </summary>
      <Table className="mt-2">
        <TableHeader>
          <TableRow>
            <TableHead>Lookup</TableHead>
            <TableHead>Sent to</TableHead>
            <TableHead>Over</TableHead>
            <TableHead>What was sent</TableHead>
            <TableHead>Result</TableHead>
            <TableHead className="text-right">ms</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {calls.map((c, i) => (
            <TableRow key={i}>
              <TableCell className="text-muted-foreground">{PROVIDERS[c.provider].name}</TableCell>
              <TableCell>
                {c.hostName && <span className="block">{c.hostName}</span>}
                {c.host !== 'local' && <span className={cn('font-mono text-xs', c.hostName && 'text-muted-foreground')}>{c.host}</span>}
              </TableCell>
              <TableCell>{PROTOCOL_TEXT[c.protocol]}</TableCell>
              <TableCell className="font-mono text-xs">{c.sent}</TableCell>
              <TableCell className={c.ok ? undefined : 'text-destructive'}>
                {c.ok ? 'OK' : 'Failed'}
                {c.cached && (
                  <Badge variant="secondary" className="ml-1.5 font-normal">
                    Cached
                  </Badge>
                )}
                {c.detail && <span className="block text-xs text-muted-foreground">{c.detail}</span>}
              </TableCell>
              <TableCell className="text-right font-mono">{c.ms}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  )
}

/** Sidebar switch, so the state is visible on every page. */
export function OnlineIndicator() {
  const on = useOnlineLookups()
  return (
    <button
      type="button"
      onClick={() => setOnlineLookups(!on)}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
      aria-pressed={on}
      title={
        on
          ? 'Lookup pages may call the lookup server when you press Look up. Click to turn off.'
          : 'Nothing leaves this browser. Click to allow online lookups.'
      }
    >
      {on ? <Globe className="size-4 text-amber-500" aria-hidden /> : <GlobeLock className="size-4 text-muted-foreground" aria-hidden />}
      <span>
        Online lookups: <span className="font-medium">{on ? 'on' : 'off'}</span>
      </span>
    </button>
  )
}
