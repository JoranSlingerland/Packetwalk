import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CallLog } from '@/components/online'
import { ErrorText, Muted, Section } from '@/components/tool-page'
import type { TlsProbeResponse, TlsProbeResult } from '@/core/online/api'

const LEGACY = new Set(['TLSv1', 'TLSv1.1'])
const NAMES: Record<string, string> = {
  TLSv1: 'TLS 1.0',
  'TLSv1.1': 'TLS 1.1',
  'TLSv1.2': 'TLS 1.2',
  'TLSv1.3': 'TLS 1.3',
  h2: 'HTTP/2 (h2)',
  'http/1.1': 'HTTP/1.1',
}

function State({ r, legacy }: { r: TlsProbeResult; legacy?: boolean }) {
  if (r.state === 'accepted') return <Badge variant={legacy ? 'destructive' : 'secondary'}>Accepted</Badge>
  if (r.state === 'refused') return <Badge variant="outline">Not accepted</Badge>
  return <Badge variant="outline">{r.state === 'no-answer' ? 'No answer' : 'Not tested'}</Badge>
}

function Rows({ title, rows, legacyWarning }: { title: string; rows: TlsProbeResult[]; legacyWarning?: boolean }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-40">{title}</TableHead>
          <TableHead className="w-32">Result</TableHead>
          <TableHead>Details</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.name}>
            <TableCell>{NAMES[r.name] ?? r.name}</TableCell>
            <TableCell>
              <State r={r} legacy={legacyWarning && LEGACY.has(r.name)} />
            </TableCell>
            <TableCell className="whitespace-normal">
              {r.state === 'accepted' ? (
                <span className="font-mono text-xs">
                  {[r.protocol !== r.name && legacyWarning ? r.protocol : undefined, r.cipher].filter(Boolean).join(', ')}
                </span>
              ) : (
                <span className="text-muted-foreground">{r.detail}</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function ProbeResult({ r }: { r: TlsProbeResponse }) {
  const legacy = r.versions.filter((v) => LEGACY.has(v.name) && v.state === 'accepted')
  const unclear = [...r.versions, ...r.alpn].some((x) => x.state === 'no-answer' || x.state === 'error')
  return (
    <div className="space-y-6">
      <Section title={`TLS versions and ALPN at ${r.host}:${r.port}`}>
        {r.status === 'error' ? (
          <ErrorText>{r.error}</ErrorText>
        ) : (
          <>
            <Muted>
              One handshake per version offering only that version, and one per protocol offering only that protocol
              {r.address && r.address !== r.host ? `, all to ${r.address}` : ''}.
            </Muted>
            <Rows title="Version" rows={r.versions} legacyWarning />
            {legacy.length > 0 && (
              <ErrorText>
                Accepts {legacy.map((v) => NAMES[v.name]).join(' and ')}: deprecated by RFC 8996 and no longer used by current browsers. Turn them off unless an
                old client still needs them.
              </ErrorText>
            )}
            <Rows title="Application protocol" rows={r.alpn} />
            <Muted>
              ALPN is how client and server agree on HTTP/2 during the handshake. HTTP/3 runs over QUIC (UDP) and is announced in an Alt-Svc header, so a TLS
              handshake can't show it.
            </Muted>
            {unclear && (
              <Muted>Some handshakes got no clear answer: a firewall or rate limit may be dropping them. Try again before drawing conclusions.</Muted>
            )}
          </>
        )}
      </Section>
      <CallLog calls={r.calls} />
    </div>
  )
}
