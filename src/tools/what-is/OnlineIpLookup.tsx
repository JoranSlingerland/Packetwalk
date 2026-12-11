import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CallLog, OnlineGate, ProviderChecklist } from '@/components/online'
import { ErrorText, FactList, Muted, Section } from '@/components/tool-page'
import { CLOUD_NAMES, type CloudId, type RangeTag } from '@/core/cloud/feeds'
import {
  IP_PROVIDERS,
  PROVIDERS,
  type BgpResult,
  type CloudResult,
  type IpResponse,
  type ProviderId,
  type ProviderResult,
  type StatusResponse,
} from '@/core/online/api'
import { api } from '@/lib/online'
import { useRequest } from '@/lib/use-request'
import { Pending, Spinner, Stale, type SlowHint } from '@/components/pending'
import { mapHref } from '@/lib/time'
import { fromRipeRdap, ripeDbHref, ripestatHref } from '@/lib/ripe-links'
import { Tip } from '@/components/ui/tooltip'

// Sites that look an address up themselves. Plain links: nothing is sent unless the user opens one.
const ELSEWHERE: { name: string; url: (ip: string) => string }[] = [
  { name: 'AbuseIPDB', url: (ip) => `https://www.abuseipdb.com/check/${ip}` },
  { name: 'VirusTotal', url: (ip) => `https://www.virustotal.com/gui/ip-address/${ip}` },
  { name: 'Shodan', url: (ip) => `https://www.shodan.io/host/${ip}` },
  { name: 'Censys', url: (ip) => `https://search.censys.io/hosts/${ip}` },
  { name: 'Cisco Talos', url: (ip) => `https://talosintelligence.com/reputation_center/lookup?search=${ip}` },
  { name: 'GreyNoise', url: (ip) => `https://viz.greynoise.io/ip/${ip}` },
]

const ext = (href: string, text: ReactNode) => (
  <a className="underline" href={href} target="_blank" rel="noreferrer noopener">
    {text}
  </a>
)

/** A prefix or AS that opens RIPEstat's page for it. */
function Stat({ resource }: { resource: string }) {
  return (
    <Tip content={`Open ${resource} on RIPEstat`}>
      <a
        className="font-mono underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
        href={ripestatHref(resource)}
        target="_blank"
        rel="noreferrer noopener"
      >
        {resource}
      </a>
    </Tip>
  )
}

function Result<T>({ id, result, children }: { id: ProviderId; result?: ProviderResult<T>; children: (data: T) => ReactNode }) {
  if (!result) return null
  return (
    <Section title={PROVIDERS[id].name}>
      {result.ok && result.data !== undefined ? children(result.data) : <ErrorText>{result.error ?? 'Lookup failed'}</ErrorText>}
    </Section>
  )
}

const RPKI_TEXT: Record<BgpResult['origins'][number]['rpki'], { badge: string; text: string; bad?: boolean }> = {
  valid: { badge: 'RPKI valid', text: 'A ROA allows this AS to announce this prefix.' },
  invalid_asn: { badge: 'RPKI invalid', text: 'The ROAs for this space name a different AS: networks that check RPKI drop this route.', bad: true },
  invalid_length: { badge: 'RPKI invalid', text: 'Announced more specifically than the ROA allows: networks that check RPKI drop this route.', bad: true },
  unknown: { badge: 'No ROA', text: 'No ROA covers this prefix, so RPKI can neither confirm nor reject the announcement.' },
  error: { badge: 'Not checked', text: 'The RPKI check failed.' },
}

const day = (iso?: string) => iso?.slice(0, 10) ?? '?'

function History({ b }: { b: BgpResult }) {
  const [showWide, setShowWide] = useState(false)
  if (b.historyError) return <Muted>Routing history not available: {b.historyError}.</Muted>
  if (!b.history?.length) return null
  const real = b.history.filter((h) => !h.wide)
  const wide = b.history.filter((h) => h.wide)
  const rows = showWide ? b.history : real
  const now = new Set(b.origins.map((o) => o.asn))
  const until = Date.parse(b.historyUntil ?? '')
  const recentOther = real.filter((h) => !h.current && !now.has(h.asn) && until - Date.parse(h.lastSeen) < 90 * 86_400_000)
  const total = real.length + (b.moreHistory ?? 0)
  return (
    <details open={!b.announced || recentOther.length > 0} className="space-y-2">
      <summary className="cursor-pointer text-sm font-medium">
        Routing history since {day(b.historySince).slice(0, 4)}: {total} origin and prefix {total === 1 ? 'pair' : 'pairs'}
      </summary>
      {recentOther.length > 0 && b.announced && (
        <ErrorText>
          In the last 90 days {[...new Set(recentOther.map((h) => `AS${h.asn}`))].join(', ')} also announced space covering this address: a change of provider,
          a leak or a hijack.
        </ErrorText>
      )}
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Prefix</TableHead>
              <TableHead>Origin</TableHead>
              <TableHead>First seen</TableHead>
              <TableHead>Last seen</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((h) => (
              <TableRow key={`${h.asn} ${h.prefix}`} className={h.current && !h.wide ? undefined : 'text-muted-foreground'}>
                <TableCell>
                  <Stat resource={h.prefix} />
                </TableCell>
                <TableCell>
                  <Stat resource={`AS${h.asn}`} />
                </TableCell>
                <TableCell className="font-mono">{day(h.firstSeen)}</TableCell>
                <TableCell>
                  <span className="font-mono">{h.current ? 'now' : day(h.lastSeen)}</span>
                  {h.wide ? (
                    <Tip content="Wider than any real allocation: a leaked aggregate, not a route for this network">
                      <Badge variant="outline" className="ml-2">
                        leak
                      </Badge>
                    </Tip>
                  ) : (
                    h.brief && (
                      <Tip content="Seen for under 30 days in all: often a leak, a hijack or a test">
                        <Badge variant="outline" className="ml-2">
                          brief
                        </Badge>
                      </Tip>
                    )
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {wide.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {showWide ? 'Including' : 'Hidden:'} {wide.length} very wide {wide.length === 1 ? 'announcement' : 'announcements'} (IPv4 wider than /8, IPv6 wider
          than /16). No network holds a block that size: these are leaked aggregates that happened to cover this address.{' '}
          <button type="button" className="underline underline-offset-2" onClick={() => setShowWide(!showWide)}>
            {showWide ? 'Hide them' : 'Show them'}
          </button>
        </p>
      )}
      {!!b.moreHistory && <Muted>{b.moreHistory} older entries left out.</Muted>}
      <Muted>
        Covering prefixes count too, so an older or larger announcement of this space shows here. Routes seen by fewer than 10 of RIPE's peers are left out.
      </Muted>
    </details>
  )
}

/** Where to read more at RIPE NCC: RIPEstat always, the RIPE Database only for what RIPE NCC assigned. */
function RipeLinks({ b, ip, rdapSource }: { b: BgpResult; ip: string; rdapSource?: string }) {
  const ripeAs = b.origins.filter((o) => o.registry === 'RIPE NCC')
  const db: [string, string][] = [
    ...(fromRipeRdap(rdapSource) ? [[ip, ip] as [string, string]] : []),
    ...ripeAs.map((o): [string, string] => [`AS${o.asn}`, `AS${o.asn}`]),
  ]
  return (
    <p className="text-sm text-muted-foreground">
      More at RIPE NCC: {ext(ripestatHref(ip), 'RIPEstat for this address')}
      {db.length > 0 && (
        <>
          {' '}
          · RIPE Database:{' '}
          {db.map(([q, label], i) => (
            <span key={q}>
              {i > 0 && ', '}
              {ext(ripeDbHref(q), label)}
            </span>
          ))}
        </>
      )}
      {!db.length && rdapSource && <>. The RIPE Database has no records for it: {rdapSource} holds the registration.</>}
    </p>
  )
}

function Routing({ b, ip, rdapSource }: { b: BgpResult; ip: string; rdapSource?: string }) {
  if (!b.announced) {
    const last = b.history?.find((h) => !h.wide)
    return (
      <div className="space-y-3">
        <p className="text-sm">
          Not announced: no route collector sees a route to this address now.{' '}
          {last ? (
            <>
              Last announced as <Stat resource={last.prefix} /> by <Stat resource={`AS${last.asn}`} />, until {day(last.lastSeen)}.
            </>
          ) : (
            !b.historyError && b.historySince && <>Never seen in BGP since {day(b.historySince)}.</>
          )}
        </p>
        <History b={b} />
        <RipeLinks b={b} ip={ip} rdapSource={rdapSource} />
      </div>
    )
  }
  const pct = b.visibility ? Math.round((b.visibility.seeing / b.visibility.total) * 100) : undefined
  const roas = b.origins.flatMap((o) => o.roas)
  const bad = b.origins.find((o) => RPKI_TEXT[o.rpki].bad)
  return (
    <div className="space-y-3">
      <FactList
        rows={[
          ['Announced prefix', b.prefix ? <Stat key="prefix" resource={b.prefix} /> : '—'],
          ...(b.visibility ? ([['Seen by', `${b.visibility.seeing} of ${b.visibility.total} route collector peers (${pct}%)`]] as [string, string][]) : []),
          ...b.origins.map((o, i): [string, ReactNode] => [
            i === 0 ? (b.origins.length > 1 ? 'Origin ASes' : 'Origin AS') : '',
            <span key={o.asn} className="flex flex-wrap items-center gap-2 font-sans">
              <Stat resource={`AS${o.asn}`} />
              {o.holder && <span>{o.holder}</span>}
              {o.registry && <span className="text-xs text-muted-foreground">assigned by {o.registry}</span>}
              <Tip content={o.error ?? RPKI_TEXT[o.rpki].text}>
                <Badge variant={RPKI_TEXT[o.rpki].bad ? 'destructive' : o.rpki === 'valid' ? 'secondary' : 'outline'}>{RPKI_TEXT[o.rpki].badge}</Badge>
              </Tip>
            </span>,
          ]),
        ]}
      />
      {b.origins.length > 1 && <Muted>More than one AS announces this prefix: anycast, a multi-homed network, or a hijack.</Muted>}
      {!!b.moreOrigins && <Muted>{b.moreOrigins} more origin AS(es) not looked up.</Muted>}
      {bad && <ErrorText>{RPKI_TEXT[bad.rpki].text}</ErrorText>}
      {pct !== undefined && pct < 90 && (
        <Muted>
          Only part of the internet carries this route: it may be being withdrawn or newly announced, or some networks filter it (for example for an invalid
          RPKI status).
        </Muted>
      )}
      {b.origins
        .filter((o) => o.rpki === 'error')
        .map((o) => (
          <Muted key={o.asn}>
            RPKI for AS{o.asn} not checked: {o.error ?? 'the check failed'}. Look up again to retry.
          </Muted>
        ))}
      {roas.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ROA prefix</TableHead>
              <TableHead>Allowed AS</TableHead>
              <TableHead>Up to</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {roas.map((r) => (
              <TableRow key={`${r.prefix}-${r.asn}-${r.maxLength}`}>
                <TableCell>
                  <Stat resource={r.prefix} />
                </TableCell>
                <TableCell>
                  <Stat resource={`AS${r.asn}`} />
                </TableCell>
                <TableCell className="font-mono">/{r.maxLength}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <History b={b} />
      <RipeLinks b={b} ip={ip} rdapSource={rdapSource} />
      <Muted>From {b.source}: what RIPE NCC's route collectors see now, which can differ from the registration and the location database above.</Muted>
    </div>
  )
}

/** Azure tag names already carry their region; AWS and Google name the service and region separately. */
function tagText(cloud: CloudId, t: RangeTag) {
  if (cloud === 'azure') return t.name
  return [t.service ?? t.name, t.region].filter(Boolean).join(' · ')
}

function CloudMatches({ c }: { c: CloudResult }) {
  const clouds = [...new Set(c.matches.map((m) => m.cloud))]
  const count = (cloud: CloudId) => c.matches.filter((m) => m.cloud === cloud).length
  return (
    <div className="space-y-4">
      <p className="text-sm">
        {clouds.length === 0 ? (
          'Not in any range Azure, AWS or Google publish.'
        ) : (
          <>
            Published by <span className="font-medium">{clouds.map((x) => CLOUD_NAMES[x]).join(' and ')}</span>
            {clouds.length === 1 && count(clouds[0]!) > 1 && `, in ${count(clouds[0]!)} nested prefixes`}.
          </>
        )}
      </p>
      {clouds.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cloud</TableHead>
              <TableHead>Prefix</TableHead>
              <TableHead>Service tags and regions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {c.matches.map((m) => (
              <TableRow key={`${m.cloud} ${m.prefix}`}>
                <TableCell className="align-top">{CLOUD_NAMES[m.cloud]}</TableCell>
                <TableCell className="align-top font-mono">{m.prefix}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="flex flex-wrap gap-1.5">
                    {m.tags.map((t) => (
                      <Badge key={JSON.stringify(t)} variant="outline" className="font-normal">
                        {tagText(m.cloud, t)}
                        {t.note && <span className="text-muted-foreground">({t.note})</span>}
                      </Badge>
                    ))}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ul className="space-y-0.5 text-xs text-muted-foreground">
        {c.sources.map((s) => (
          <li key={s.cloud}>
            <span className="text-foreground">{CLOUD_NAMES[s.cloud]}:</span>{' '}
            {s.feeds.map((f, i) => (
              <span key={f.url}>
                {i > 0 && '; '}
                {ext(f.url, f.title)} ({f.version}, published {f.published.slice(0, 10)})
              </span>
            ))}
            {s.error && <span className="text-destructive"> {s.error}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Results({ r }: { r: IpResponse }) {
  return (
    <div className="space-y-8">
      <Result id="geo" result={r.geo}>
        {(g) => (
          <div className="space-y-2">
            <FactList
              rows={[
                ['Country', g.country ? `${g.country.name} (${g.country.code})` : '—'],
                ['Region', g.region ?? '—'],
                ['City', g.city ?? '—'],
                [
                  'Coordinates',
                  g.location ? (
                    <Tip content="Open on OpenStreetMap (that site receives these coordinates)">
                      <a
                        className="underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
                        href={mapHref(g.location.latitude, g.location.longitude)}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        {g.location.latitude}, {g.location.longitude}
                      </a>
                    </Tip>
                  ) : (
                    '—'
                  ),
                ],
                ['Network', g.asn ? `AS${g.asn.number} ${g.asn.organization}` : '—'],
              ]}
            />
            <Muted>
              From {g.database} on the lookup server; city-level positions are approximate.{' '}
              {ext(PROVIDERS.geo.attribution!.href, PROVIDERS.geo.attribution!.text)}.
            </Muted>
          </div>
        )}
      </Result>

      <Result id="cloud" result={r.cloud}>
        {(c) => <CloudMatches c={c} />}
      </Result>

      <Result id="bgp" result={r.bgp}>
        {(b) => <Routing b={b} ip={r.ip} rdapSource={r.rdap?.ok ? r.rdap.data?.source : undefined} />}
      </Result>

      <Result id="ptr" result={r.ptr}>
        {(names) =>
          names.length > 0 ? (
            <FactList
              rows={names.map((n, i) => [
                i === 0 ? 'PTR' : '',
                <Tip key={n} content={`Trace ${n} in DNS`}>
                  <Link className="underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground" to={dnsHref(n)}>
                    {n}
                  </Link>
                </Tip>,
              ])}
            />
          ) : (
            <Muted>No PTR record.</Muted>
          )
        }
      </Result>

      <Result id="rdap" result={r.rdap}>
        {(d) => (
          <FactList
            rows={[
              ['Network', [d.name, d.handle && d.handle !== d.name ? `(${d.handle})` : ''].filter(Boolean).join(' ') || '—'],
              ['Range', d.range ?? '—'],
              ['CIDR', d.cidrs.join(', ') || '—'],
              ['Type', d.type ?? '—'],
              ['Holder', d.registrant ?? '—'],
              ['Country', d.country ?? '—'],
              ['Abuse contact', d.abuseEmails.join(', ') || '—'],
              ['Registered', d.registered?.slice(0, 10) ?? '—'],
              ['Last changed', d.lastChanged?.slice(0, 10) ?? '—'],
              ['Registry', d.source],
            ]}
          />
        )}
      </Result>

      <Result id="dnsbl" result={r.dnsbl}>
        {(lists) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>List</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Meaning</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lists.map((l) => (
                <TableRow key={l.zone}>
                  <TableCell>
                    {l.list}
                    <span className="block font-mono text-xs text-muted-foreground">{l.zone}</span>
                  </TableCell>
                  <TableCell>
                    {l.error ? (
                      <Badge variant="outline">Not checked</Badge>
                    ) : !l.listed ? (
                      <Badge variant="outline">Not listed</Badge>
                    ) : l.codes.every((c) => c.policy) ? (
                      <Badge variant="secondary">Policy listing</Badge>
                    ) : (
                      <Badge variant="destructive">Listed</Badge>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal">{l.error ?? (l.codes.map((c) => `${c.meaning} (${c.code})`).join('; ') || '—')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Result>

      <Result id="abuseipdb" result={r.abuseipdb}>
        {(a) => (
          <FactList
            rows={[
              ['Confidence of abuse', `${a.score}%`],
              ['Reports (90 days)', String(a.reports)],
              ['Last reported', a.lastReported?.slice(0, 10) ?? '—'],
              ['Usage', a.usageType ?? '—'],
              ['ISP', a.isp ?? '—'],
              ['Domain', a.domain ?? '—'],
              ['Tor exit node', a.isTor ? 'Yes' : 'No'],
            ]}
          />
        )}
      </Result>

      <CallLog calls={r.calls} />
    </div>
  )
}

/** Why the selected lookups can take a while; the answer comes when the slowest is done. */
function ipHints(selected: ProviderId[]): SlowHint[] {
  const hints: SlowHint[] = [{ after: 4, text: 'All the answers come back together, when the slowest lookup is done.' }]
  if (selected.includes('cloud'))
    hints.push({ after: 6, text: 'Cloud provider ranges downloads each cloud’s published list the first time; that can take up to 30 s.' })
  if (selected.includes('bgp')) hints.push({ after: 6, text: 'Routing asks RIPEstat several questions, up to 10 s each.' })
  return hints
}

const dnsHref = (name: string) => `/dns?${new URLSearchParams({ name: name.replace(/\.$/, ''), run: '1' })}`

function Lookup({ ip, status, run: runToken }: { ip: string; status: StatusResponse; run?: string }) {
  const offered = IP_PROVIDERS.filter((id) => status.providers.some((p) => p.id === id && p.enabled))
  const [selected, setSelected] = useState<ProviderId[]>(offered)
  const request = useRequest<IpResponse>()
  const { result, error, busy } = request
  const run = () => void request.run((signal) => api.ip({ ip, providers: selected }, signal))

  // A link with ?lookup=1, or Enter in the address field, starts the lookup.
  const start = useEffectEvent(() => {
    if (!busy && selected.length > 0) run()
  })
  useEffect(() => {
    // Starting a request to the lookup server is the outside effect; its state updates follow from it.
    // oxlint-disable-next-line react/set-state-in-effect
    if (runToken) start()
  }, [runToken])

  return (
    <div className="space-y-6">
      <ProviderChecklist ids={IP_PROVIDERS} status={status} selected={selected} onChange={setSelected} />
      <div className="flex items-center gap-3">
        <Button onClick={run} disabled={busy || selected.length === 0}>
          {busy && <Spinner />}
          {busy ? 'Looking up…' : `Look up ${ip}`}
        </Button>
        {selected.length === 0 && <Muted>Pick at least one lookup.</Muted>}
      </div>
      {busy && (
        <Pending
          label={`Asking the lookup server about ${ip}:`}
          items={selected.map((id) => PROVIDERS[id].name)}
          hints={ipHints(selected)}
          onStop={request.stop}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {result && (
        <Stale busy={busy}>
          <Results r={result} />
        </Stale>
      )}
    </div>
  )
}

/** Online lookups for a public address: location, cloud ranges, owner, reverse DNS and reputation. */
export function OnlineIpLookup({ ip, isPublic, category, run }: { ip: string; isPublic: boolean; category: string; run?: string }) {
  return (
    <Section title="Online lookups">
      {isPublic ? (
        <OnlineGate providers={IP_PROVIDERS}>{(status) => <Lookup key={ip} ip={ip} status={status} run={run} />}</OnlineGate>
      ) : (
        <Muted>Only public addresses can be looked up online; this one is {category.toLowerCase()}, so its meaning is above.</Muted>
      )}
      {isPublic && (
        <div className="space-y-1 pt-2 text-sm">
          <p className="text-muted-foreground">Check it elsewhere. These links open the site in a new tab and send it the address; Packetwalk sends nothing.</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {ELSEWHERE.map((s) => (
              <span key={s.name}>{ext(s.url(ip), s.name)}</span>
            ))}
          </p>
        </div>
      )}
    </Section>
  )
}
