import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CallLog, OnlineGate, ProviderChecklist } from '@/components/online'
import { ErrorText, FactList, Muted, Section } from '@/components/tool-page'
import { CLOUD_NAMES, type CloudId, type RangeTag } from '@/core/cloud/feeds'
import { IP_PROVIDERS, PROVIDERS, type CloudResult, type IpResponse, type ProviderId, type ProviderResult, type StatusResponse } from '@/core/online/api'
import { api } from '@/lib/online'
import { mapHref, timeAgo } from '@/lib/time'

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

function Result<T>({ id, result, children }: { id: ProviderId; result?: ProviderResult<T>; children: (data: T) => ReactNode }) {
  if (!result) return null
  return (
    <Section title={PROVIDERS[id].name}>
      {result.ok && result.data !== undefined ? children(result.data) : <ErrorText>{result.error ?? 'Lookup failed'}</ErrorText>}
    </Section>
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
            {s.fetched && (
              <>
                {' '}
                <Badge variant={s.cached ? 'secondary' : 'outline'} className="font-normal" title={new Date(s.fetched).toLocaleString()}>
                  {s.cached ? `Cached copy, downloaded ${timeAgo(s.fetched)}` : 'Downloaded for this lookup'}
                </Badge>
                {s.ttlHours !== undefined && ` · the server keeps a copy for ${s.ttlHours} h`}
              </>
            )}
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
                    <a
                      className="underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
                      href={mapHref(g.location.latitude, g.location.longitude)}
                      target="_blank"
                      rel="noreferrer noopener"
                      title="Open on OpenStreetMap (that site receives these coordinates)"
                    >
                      {g.location.latitude}, {g.location.longitude}
                    </a>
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

      <Result id="ptr" result={r.ptr}>
        {(names) =>
          names.length > 0 ? (
            <FactList
              rows={names.map((n, i) => [
                i === 0 ? 'PTR' : '',
                <Link
                  key={n}
                  className="underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
                  to={dnsHref(n)}
                  title={`Trace ${n} in DNS`}
                >
                  {n}
                </Link>,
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

const dnsHref = (name: string) => `/dns?${new URLSearchParams({ name: name.replace(/\.$/, ''), run: '1' })}`

function Lookup({ ip, status, run: runToken }: { ip: string; status: StatusResponse; run?: string }) {
  const offered = IP_PROVIDERS.filter((id) => status.providers.some((p) => p.id === id && p.enabled))
  const [selected, setSelected] = useState<ProviderId[]>(offered)
  const [result, setResult] = useState<IpResponse>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const run = async () => {
    setBusy(true)
    setError(undefined)
    try {
      setResult(await api.ip({ ip, providers: selected }))
    } catch (e) {
      setResult(undefined)
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // A link with ?lookup=1, or Enter in the address field, starts the lookup.
  const start = useEffectEvent(() => {
    if (!busy && selected.length > 0) void run()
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
          {busy ? 'Looking up…' : `Look up ${ip}`}
        </Button>
        {selected.length === 0 && <Muted>Pick at least one lookup.</Muted>}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {result && <Results r={result} />}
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
