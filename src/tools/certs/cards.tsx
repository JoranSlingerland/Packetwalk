import { useEffect, useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/copy-button'
import { FactList } from '@/components/tool-page'
import {
  fingerprints,
  label,
  toPem,
  type Certificate,
  type CertificateRequest,
  type ChainLink,
  type Extension,
  type KeyMatch,
  type PrivateKeyInfo,
  type PublicKeyInfo,
  type SignatureCheck,
} from '@/core/cert'
import { cn } from '@/lib/utils'

const DAY = 86_400_000

const utc = (d: Date) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`

const keyText = (k: Pick<PublicKeyInfo, 'algorithm' | 'bits' | 'curve'>) =>
  k.algorithm === 'EC' ? `EC ${k.curve ?? ''}`.trim() : k.bits && k.algorithm.startsWith('RSA') ? `${k.algorithm} ${k.bits}-bit` : k.algorithm

/** Expired, not yet valid, or how long is left; amber under 30 days. */
export function Validity({ c, now }: { c: Certificate; now: number }) {
  if (now > c.notAfter.getTime()) return <Badge variant="destructive">Expired {Math.ceil((now - c.notAfter.getTime()) / DAY)} days ago</Badge>
  if (now < c.notBefore.getTime()) return <Badge variant="destructive">Not valid until {utc(c.notBefore).slice(0, 10)}</Badge>
  const days = Math.floor((c.notAfter.getTime() - now) / DAY)
  return (
    <Badge variant="outline" className={cn(days < 30 && 'border-amber-500 text-amber-700 dark:text-amber-400')}>
      {days} day{days === 1 ? '' : 's'} left
    </Badge>
  )
}

function roleOf(c: Certificate): string {
  if (c.selfIssued && c.isCa) return 'Root CA'
  if (c.selfIssued) return 'Self-signed'
  if (c.isCa) return 'Intermediate CA'
  return 'End entity'
}

const SIGNATURE_TEXT: Record<SignatureCheck, string> = {
  valid: 'signature checks out',
  invalid: 'signature does NOT match',
  unsupported: 'signature not checked (algorithm not supported in the browser)',
}

function IssuerNote({ link, index, count }: { link?: ChainLink; index: number; count: number }) {
  if (!link) return null
  if (link.issuer === undefined)
    return <span className="text-muted-foreground">Issuer not in this list{count > 1 ? '' : ' (paste the chain to check it)'}</span>
  const who = link.issuer === index ? 'Signed by itself' : `Issued by #${link.issuer + 1}`
  return (
    <span
      className={cn(
        link.signature === 'invalid' ? 'text-destructive' : link.signature === 'valid' ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground',
      )}
    >{`${who}: ${SIGNATURE_TEXT[link.signature ?? 'unsupported']}`}</span>
  )
}

function useFingerprints(der: Uint8Array) {
  const [f, setF] = useState<{ sha1: string; sha256: string }>()
  useEffect(() => {
    let live = true
    void fingerprints(der).then((r) => live && setF(r))
    return () => {
      live = false
    }
  }, [der])
  return f
}

function Extensions({ list }: { list: Extension[] }) {
  if (list.length === 0) return null
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">All {list.length} extensions</summary>
      <dl className="mt-2 space-y-2">
        {list.map((e, i) => (
          <div key={i}>
            <dt className="font-medium">
              {e.name}
              {e.critical && <span className="ml-2 text-xs text-muted-foreground">critical</span>}
              {e.name !== e.oid && <span className="ml-2 font-mono text-xs text-muted-foreground">{e.oid}</span>}
            </dt>
            <dd className="font-mono text-xs break-all text-muted-foreground">
              {e.values.map((v, j) => (
                <div key={j}>{v}</div>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

function Card({ title, badges, children, actions }: { title: ReactNode; badges?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <article className="min-w-0 space-y-3 rounded-lg border border-l-[3px] border-l-(--group) p-4">
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="mr-1 font-mono text-sm font-semibold break-all">{title}</h3>
        {badges}
        <span className="ml-auto flex gap-2">{actions}</span>
      </header>
      {children}
    </article>
  )
}

const list = (xs: string[]) => (xs.length ? xs.join(', ') : '—')

export function CertificateCard({
  c,
  index,
  count,
  link,
  now,
  extra,
}: {
  c: Certificate
  index: number
  count: number
  link?: ChainLink
  now: number
  extra?: ReactNode
}) {
  const f = useFingerprints(c.der)
  const rows: [string, ReactNode][] = [
    ['Subject', c.subject.text || '—'],
    ['Issuer', c.issuer.text || '—'],
    ['Valid', `${utc(c.notBefore)} to ${utc(c.notAfter)}`],
    ['Names (SANs)', c.altNames.length ? c.altNames.map((a) => (a.type === 'DNS' ? a.value : `${a.type}: ${a.value}`)).join(', ') : '—'],
    ['Key', keyText(c.publicKey)],
    ['Signature', c.signatureAlgorithm.name],
    ['Serial', c.serial],
  ]
  if (c.keyUsage.length) rows.push(['Key usage', list(c.keyUsage)])
  if (c.extendedKeyUsage.length) rows.push(['Used for', list(c.extendedKeyUsage)])
  if (c.policies.length) rows.push(['Policies', list(c.policies)])
  if (c.ocsp.length || c.caIssuers.length) rows.push(['Issuer info', [...c.ocsp.map((u) => `OCSP ${u}`), ...c.caIssuers.map((u) => `CA ${u}`)].join(', ')])
  if (c.crl.length) rows.push(['CRL', list(c.crl)])
  rows.push(['SHA-256', f?.sha256 ?? '…'], ['SHA-1', f?.sha1 ?? '…'])
  return (
    <Card
      title={`#${index + 1} ${label(c)}`}
      badges={
        <>
          <Badge variant="secondary">{roleOf(c)}</Badge>
          <Validity c={c} now={now} />
          {c.signatureAlgorithm.hash === 'SHA-1' || c.signatureAlgorithm.hash === 'MD5' ? (
            <Badge variant="destructive">Weak {c.signatureAlgorithm.hash} signature</Badge>
          ) : null}
        </>
      }
      actions={<CopyButton text={toPem('CERTIFICATE', c.der)} label="PEM" />}
    >
      <p className="text-sm">
        <IssuerNote link={link} index={index} count={count} />
      </p>
      {extra}
      <FactList rows={rows} />
      <Extensions list={c.extensions} />
    </Card>
  )
}

export function RequestCard({ r, index, selfCheck }: { r: CertificateRequest; index: number; selfCheck?: SignatureCheck }) {
  return (
    <Card
      title={`#${index + 1} ${label(r)}`}
      badges={<Badge variant="secondary">Certificate request</Badge>}
      actions={<CopyButton text={toPem('CERTIFICATE REQUEST', r.der)} label="PEM" />}
    >
      {selfCheck && (
        <p className={cn('text-sm', selfCheck === 'invalid' ? 'text-destructive' : 'text-muted-foreground')}>
          {selfCheck === 'valid'
            ? 'Signed by its own key, as a request should be.'
            : selfCheck === 'invalid'
              ? "The request's signature doesn't match its key."
              : 'Signature not checked here.'}
        </p>
      )}
      <FactList
        rows={[
          ['Subject', r.subject.text || '—'],
          ['Names (SANs)', r.altNames.length ? r.altNames.map((a) => (a.type === 'DNS' ? a.value : `${a.type}: ${a.value}`)).join(', ') : '—'],
          ['Key', keyText(r.publicKey)],
          ['Signature', r.signatureAlgorithm.name],
        ]}
      />
      <Extensions list={r.extensions} />
    </Card>
  )
}

const MATCH_TEXT: Record<KeyMatch, string> = { match: 'matches', different: 'does not match', unsupported: "can't be compared here" }

export function KeyCard({ k, index, matches }: { k: PrivateKeyInfo; index: number; matches: { target: string; result: KeyMatch }[] }) {
  return (
    <Card title={`#${index + 1} Private key`} badges={<Badge variant="secondary">{k.format}</Badge>}>
      <FactList rows={[['Key', keyText(k)]]} />
      {matches.length === 0 ? (
        <p className="text-sm text-muted-foreground">Paste a certificate or request with it to check that they belong together.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {matches.map((m) => (
            <li
              key={m.target}
              className={cn(
                m.result === 'match' ? 'text-emerald-700 dark:text-emerald-400' : m.result === 'different' ? 'text-muted-foreground' : 'text-muted-foreground',
              )}
            >
              {m.result === 'match' ? '✓' : '·'} {MATCH_TEXT[m.result]} {m.target}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
