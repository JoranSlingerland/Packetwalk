import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CallLog, OnlineGate, ProviderChecklist } from '@/components/online'
import { ErrorText, FactList, Muted, Section } from '@/components/tool-page'
import { IP_PROVIDERS, PROVIDERS, type IpResponse, type ProviderId, type ProviderResult, type StatusResponse } from '@/core/online/api'
import { apiPost } from '@/lib/online'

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
                ['Coordinates', g.location ? `${g.location.latitude}, ${g.location.longitude}` : '—'],
                ['Network', g.asn ? `AS${g.asn.number} ${g.asn.organization}` : '—'],
              ]}
            />
            <Muted>
              From {g.database} on the lookup server; city-level positions are approximate. {ext(PROVIDERS.geo.attribution!.href, PROVIDERS.geo.attribution!.text)}.
            </Muted>
          </div>
        )}
      </Result>

      <Result id="ptr" result={r.ptr}>
        {(names) => (names.length > 0 ? <FactList rows={names.map((n, i) => [i === 0 ? 'PTR' : '', n])} /> : <Muted>No PTR record.</Muted>)}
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
                    <span className="text-muted-foreground block font-mono text-xs">{l.zone}</span>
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
                  <TableCell className="whitespace-normal">
                    {l.error ?? (l.codes.map((c) => `${c.meaning} (${c.code})`).join('; ') || '—')}
                  </TableCell>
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

      <CallLog calls={r.calls} open />
    </div>
  )
}

function Lookup({ ip, status }: { ip: string; status: StatusResponse }) {
  const offered = IP_PROVIDERS.filter((id) => status.providers.some((p) => p.id === id && p.enabled))
  const [selected, setSelected] = useState<ProviderId[]>(offered)
  const [result, setResult] = useState<IpResponse>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const run = async () => {
    setBusy(true)
    setError(undefined)
    try {
      setResult(await apiPost<IpResponse>('/api/ip', { ip, providers: selected }))
    } catch (e) {
      setResult(undefined)
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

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

/** Online lookups for a public address: location, owner, reverse DNS and reputation. */
export function OnlineIpLookup({ ip, isPublic, category }: { ip: string; isPublic: boolean; category: string }) {
  return (
    <Section title="Online lookups">
      {isPublic ? (
        <OnlineGate providers={IP_PROVIDERS}>{(status) => <Lookup key={ip} ip={ip} status={status} />}</OnlineGate>
      ) : (
        <Muted>Only public addresses can be looked up online; this one is {category.toLowerCase()}, so its meaning is above.</Muted>
      )}
      {isPublic && (
        <div className="space-y-1 pt-2 text-sm">
          <p className="text-muted-foreground">
            Check it elsewhere. These links open the site in a new tab and send it the address; Packetwalk sends nothing.
          </p>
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
