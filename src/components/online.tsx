import { useId, useRef, useState, type ReactNode } from 'react'
import { Globe, GlobeLock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PROVIDERS, type CallRecord, type ProviderId, type ProviderStatus, type StatusResponse } from '@/core/online/api'
import { api, setOnlineLookups, useApiStatus, useOnlineLookups } from '@/lib/online'
import { timeAgo } from '@/lib/time'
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
  const server = useApiStatus()

  if (server.state === 'off') {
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
  if (server.state === 'loading') return <p className="text-sm text-muted-foreground">Checking the lookup server…</p>
  if (server.state === 'unavailable') {
    return (
      <div className="space-y-2 rounded-lg border border-dashed p-4 text-sm">
        <p className="font-medium">No lookup server</p>
        <p className="text-muted-foreground">
          {server.error}. Online lookups need the optional <code>packetwalk-api</code> container next to this site; see the README.
        </p>
        <Button variant="outline" size="sm" onClick={() => setOnlineLookups(false)}>
          Turn online lookups off
        </Button>
      </div>
    )
  }
  return <>{children(server.status)}</>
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
                {s?.version && <span className="font-normal text-muted-foreground"> · {s.version}</span>}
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
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">
        <span className="font-medium">Calls made: </span>
        <span className="text-muted-foreground">
          {calls.length} {calls.length === 1 ? 'call' : 'calls'} to {hosts.size} outside {hosts.size === 1 ? 'host' : 'hosts'}
          {calls.some((c) => c.protocol === 'local' && !c.cached) && ', plus the on-server database'}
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

type Live = { state: 'loading' } | { state: 'error'; error: string } | { state: 'ready'; status: StatusResponse; at: number }

/** What the lookup server holds right now: data editions, downloaded lists and their age, cached name servers. */
function ServerState({ live }: { live: Live }) {
  if (live.state === 'loading') return <p className="text-muted-foreground">Asking the lookup server…</p>
  if (live.state === 'error') return <p className="text-muted-foreground">{live.error}</p>
  const providers = live.status.providers
  const dnsCache = providers.find((p) => p.cachedZones !== undefined)?.cachedZones
  return (
    <dl className="space-y-2">
      {providers.map((p) => (
        <div key={p.id}>
          <dt className={cn('font-medium', !p.enabled && 'text-muted-foreground')}>
            {PROVIDERS[p.id].name}
            {p.version && <span className="font-normal text-muted-foreground"> · {p.version}</span>}
          </dt>
          {!p.enabled && <dd className="text-muted-foreground">Off: {p.reason ?? 'not offered by this server'}</dd>}
          {p.id === 'cloud' && p.enabled && (
            <dd className="text-muted-foreground">
              {p.sources?.length ? (
                <ul className="space-y-0.5">
                  {p.sources.map((s) => (
                    <li key={s.name} className="flex justify-between gap-3">
                      <span
                        className="min-w-0 truncate"
                        title={[s.name, s.version, s.published && `published ${s.published.slice(0, 10)}`].filter(Boolean).join(' · ')}
                      >
                        {s.name}
                        {s.version && <span className="font-mono"> · {s.version}</span>}
                      </span>
                      <span className={cn('shrink-0', s.error && 'text-destructive')} title={s.error ? `Last refresh failed: ${s.error}` : undefined}>
                        {s.fetched ? timeAgo(s.fetched, live.at) : 'not loaded'}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                'Nothing downloaded yet: the first lookup fetches the lists.'
              )}
              {p.ttlHours !== undefined && <span className="mt-0.5 block">Downloaded when first needed, kept {p.ttlHours} h.</span>}
            </dd>
          )}
        </div>
      ))}
      {dnsCache !== undefined && (
        <div className="border-t pt-2 text-muted-foreground">
          Name servers of {dnsCache} {dnsCache === 1 ? 'zone' : 'zones'} remembered, so reverse DNS and blocklist lookups can skip the root. A DNS trace always
          starts at the root.
        </div>
      )}
    </dl>
  )
}

/**
 * Sidebar switch, so the state is visible on every page. Hovering or
 * focusing it shows what the lookup server holds right now (asked fresh,
 * and only while lookups are on).
 */
export function OnlineIndicator() {
  const on = useOnlineLookups()
  const panelId = useId()
  const [live, setLive] = useState<Live>({ state: 'loading' })
  const asked = useRef(0)

  const refresh = () => {
    if (!on || Date.now() - asked.current < 5000) return
    asked.current = Date.now()
    setLive((l) => (l.state === 'ready' ? l : { state: 'loading' }))
    api.status().then(
      (status) => setLive({ state: 'ready', status, at: Date.now() }),
      (e: Error) => setLive({ state: 'error', error: e.message }),
    )
  }

  return (
    <div className="group relative" onMouseEnter={refresh} onFocus={refresh}>
      <button
        type="button"
        onClick={() => setOnlineLookups(!on)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
        aria-pressed={on}
        aria-describedby={panelId}
      >
        {on ? <Globe className="size-4 text-amber-500" aria-hidden /> : <GlobeLock className="size-4 text-muted-foreground" aria-hidden />}
        <span>
          Online lookups: <span className="font-medium">{on ? 'on' : 'off'}</span>
        </span>
      </button>
      <div
        id={panelId}
        role="tooltip"
        className="invisible absolute bottom-full left-0 z-50 mb-2 w-96 max-w-[85vw] space-y-2 rounded-lg border bg-popover p-3 text-xs text-popover-foreground opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {on ? (
          <>
            <p>Lookup pages may call the lookup server when you press Look up. Click to turn off.</p>
            <div className="border-t pt-2">
              <ServerState live={live} />
            </div>
          </>
        ) : (
          <p>Nothing leaves this browser. Click to allow online lookups.</p>
        )}
      </div>
    </div>
  )
}
