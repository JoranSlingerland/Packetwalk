import { useRef, useState, type ReactNode } from 'react'
import { Globe, GlobeLock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PROVIDERS, type CallRecord, type ProviderId, type ProviderStatus, type StatusResponse } from '@/core/online/api'
import { api, SIGN_OUT_HREF, setOnlineLookups, signInHref, useApiStatus, useOnlineLookups } from '@/lib/online'
import { timeAgo } from '@/lib/time'
import { cn } from '@/lib/utils'

/** GitHub's mark, drawn small for the sign-in button (lucide has no brand icons). */
function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-4 fill-current">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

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
  if (server.state === 'sign-in') {
    return (
      <div className="space-y-3 rounded-lg border border-dashed p-4 text-sm">
        <div className="flex items-start gap-3">
          <GlobeLock className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="space-y-1">
            <p className="font-medium">Sign in to use online lookups</p>
            <p className="text-muted-foreground">
              This site&apos;s lookup server is only for the people on its list. Sign in with GitHub to use it; everything else in Packetwalk works without
              signing in.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <a href={signInHref()}>
              <GitHubMark />
              Sign in with GitHub
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setOnlineLookups(false)}>
            Turn online lookups off
          </Button>
        </div>
      </div>
    )
  }
  if (server.state === 'refused') {
    return (
      <div className="space-y-2 rounded-lg border border-dashed p-4 text-sm">
        <p className="font-medium">Signed in, but not allowed</p>
        <p className="text-muted-foreground">
          {server.error}. Ask whoever runs this site to add your GitHub account&apos;s email, or sign in with another account.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={SIGN_OUT_HREF}>Sign out</a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setOnlineLookups(false)}>
            Turn online lookups off
          </Button>
        </div>
      </div>
    )
  }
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

const PROTOCOL_TEXT: Record<CallRecord['protocol'], string> = {
  'dns-udp': 'DNS/UDP',
  'dns-tcp': 'DNS/TCP',
  https: 'HTTPS',
  tls: 'TLS',
  tcp: 'TCP',
  quic: 'QUIC',
  local: 'On server',
}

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
                      <span className="min-w-0 truncate">
                        {s.name}
                        {s.version && <span className="font-mono"> · {s.version}</span>}
                      </span>
                      <span className={cn('shrink-0', s.error && 'text-destructive')}>
                        {s.error ? 'refresh failed' : s.fetched ? timeAgo(s.fetched, live.at) : 'not loaded'}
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
    <Tip
      side="top"
      align="start"
      onOpenChange={(open) => open && refresh()}
      className="w-96 max-w-[85vw] space-y-2 p-3"
      content={
        on ? (
          <>
            <p>
              Lookup pages may call the lookup server when you press Look up. The page also asks it, now and then, whether a newer Packetwalk release is out
              (the server asks GitHub). Click to turn off.
            </p>
            {live.state === 'ready' && live.status.user && (
              <p className="border-t pt-2">
                Signed in as <span className="font-medium">{live.status.user}</span>.{' '}
                <a href={SIGN_OUT_HREF} className="underline underline-offset-2">
                  Sign out
                </a>
              </p>
            )}
            <div className="border-t pt-2">
              <ServerState live={live} />
            </div>
          </>
        ) : (
          <p>Nothing leaves this browser. Click to allow online lookups, and a check for new Packetwalk releases.</p>
        )
      }
    >
      <button
        type="button"
        onClick={() => setOnlineLookups(!on)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
        aria-pressed={on}
      >
        {on ? <Globe className="size-4 text-amber-500" aria-hidden /> : <GlobeLock className="size-4 text-muted-foreground" aria-hidden />}
        <span>
          Online lookups: <span className="font-medium">{on ? 'on' : 'off'}</span>
        </span>
      </button>
    </Tip>
  )
}

/** The sidebar switch, and under it a sign-in link while the lookup server wants one. */
export function OnlineControls() {
  const server = useApiStatus()
  return (
    <div>
      <OnlineIndicator />
      {server.state === 'sign-in' && (
        <a href={signInHref()} className="flex items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          <GitHubMark />
          Sign in to use them
        </a>
      )}
    </div>
  )
}
