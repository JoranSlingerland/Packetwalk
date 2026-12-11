import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Segmented } from '@/components/segmented'
import { CallLog, OnlineGate } from '@/components/online'
import { ErrorText, FactList, Muted, Section, ToolPage } from '@/components/tool-page'
import {
  checkSignature,
  coversHost,
  keyMatches,
  label,
  linkChain,
  readFileBytes,
  readItems,
  readPem,
  toPem,
  type CertItem,
  type Certificate,
  type CertificateRequest,
  type ChainLink,
  type KeyMatch,
  type SignatureCheck,
} from '@/core/cert'
import { tryParseIp } from '@/core/ip'
import { parseHostPort } from '@/core/net/host-port'
import { PROVIDERS, type TlsProbeResponse, type TlsResponse } from '@/core/online/api'
import { ProbeResult } from './ProbeResult'
import { api } from '@/lib/online'
import { useRunRequest, useUrlState } from '@/lib/use-url-state'
import { CertificateCard, KeyCard, RequestCard } from './cards'
import { useRequest } from '@/lib/use-request'
import { Pending, Spinner, Stale } from '@/components/pending'

type Mode = 'paste' | 'site' | 'convert'

// The converter brings node-forge for PFX encryption; load it only when asked for.
const ConvertPanel = lazy(() => import('./ConvertPanel'))

/** Chain links, request self-signatures and key matches: all async WebCrypto work, redone when the input changes. */
function useChecks(items: CertItem[]) {
  const [checks, setChecks] = useState<{
    links: ChainLink[]
    requests: Map<number, SignatureCheck>
    keys: Map<number, { target: string; result: KeyMatch }[]>
  }>()
  useEffect(() => {
    let live = true
    const certs = items.filter((i): i is Certificate => i.kind === 'certificate')
    const run = async () => {
      const links = await linkChain(certs)
      const requests = new Map<number, SignatureCheck>()
      const keys = new Map<number, { target: string; result: KeyMatch }[]>()
      for (const [i, item] of items.entries()) {
        if (item.kind === 'request') requests.set(i, await checkSignature(item, item))
        if (item.kind === 'private-key') {
          const targets = items
            .map((t, j) => ({ t, j }))
            .filter((x): x is { t: Certificate | CertificateRequest; j: number } => x.t.kind === 'certificate' || x.t.kind === 'request')
          keys.set(i, await Promise.all(targets.map(async ({ t, j }) => ({ target: `#${j + 1} ${label(t)}`, result: await keyMatches(item, t.publicKey) }))))
        }
      }
      if (live) setChecks({ links, requests, keys })
    }
    void run()
    return () => {
      live = false
    }
  }, [items])
  return checks
}

function Items({ items, now }: { items: CertItem[]; now: number }) {
  const checks = useChecks(items)
  const certIndex = new Map<number, number>()
  items.forEach((it, i) => it.kind === 'certificate' && certIndex.set(i, certIndex.size))
  const certCount = certIndex.size
  // Chain links refer to positions among the certificates; show them as positions in the whole list.
  const certAt = [...certIndex.keys()]
  return (
    <div className="space-y-4">
      {items.map((it, i) => {
        switch (it.kind) {
          case 'certificate': {
            const link = checks?.links[certIndex.get(i)!]
            const mapped = link && { ...link, issuer: link.issuer === undefined ? undefined : certAt[link.issuer] }
            return <CertificateCard key={i} c={it} index={i} count={certCount} link={mapped} now={now} />
          }
          case 'request':
            return <RequestCard key={i} r={it} index={i} selfCheck={checks?.requests.get(i)} />
          case 'private-key':
            return <KeyCard key={i} k={it} index={i} matches={checks?.keys.get(i) ?? []} />
          default:
            return (
              <ErrorText key={i}>
                #{i + 1} {it.label === 'DER' ? 'Block' : it.label}: {it.message}
              </ErrorText>
            )
        }
      })}
    </div>
  )
}

function summary(items: CertItem[]) {
  const n = (kind: CertItem['kind']) => items.filter((i) => i.kind === kind).length
  const parts = [
    [n('certificate'), 'certificate'],
    [n('request'), 'request'],
    [n('private-key'), 'private key'],
    [n('error'), 'unreadable block'],
  ] as const
  return parts
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}${count === 1 ? '' : 's'}`)
    .join(', ')
}

function PastePanel() {
  // Pasted text never goes in the URL: it may hold a private key.
  const pasted = (useLocation().state as { text?: string } | null)?.text
  const [text, setText] = useState(pasted ?? '')
  const [fileError, setFileError] = useState<string>()
  const [now] = useState(() => Date.now())

  const parsed = useMemo((): { items: CertItem[]; error?: string } => {
    try {
      return { items: readItems(readPem(text)) }
    } catch (e) {
      return { items: [], error: (e as Error).message }
    }
  }, [text])

  const loadFile = async (file?: File) => {
    if (!file) return
    setFileError(undefined)
    if (file.size > 1_000_000) return setFileError('That file is over 1 MB; certificates are a few KB.')
    const blocks = readFileBytes(new Uint8Array(await file.arrayBuffer()))
    if (blocks.length === 0) return setFileError(`Nothing readable in ${file.name}. For a PFX/PKCS#12 file, use Convert and PFX.`)
    // Show it as PEM text, so a DER file can be edited and copied like a pasted one.
    setText(blocks.map((b) => toPem(b.label === 'DER' ? 'CERTIFICATE' : b.label, b.der)).join(''))
  }

  const hasKey = parsed.items.some((i) => i.kind === 'private-key')
  return (
    <div className="space-y-6">
      <Section title="Certificates, requests and keys">
        <Textarea
          className="max-h-80 font-mono text-xs"
          rows={10}
          value={text}
          placeholder={'-----BEGIN CERTIFICATE-----\n…\n-----END CERTIFICATE-----'}
          onChange={(e) => setText(e.target.value)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void loadFile(e.dataTransfer.files[0])
          }}
          spellCheck={false}
          aria-label="PEM text"
        />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Label htmlFor="cert-file" className="font-normal text-muted-foreground">
            Or drop a file on the box (.pem, .crt, .cer, .der, .csr, .key), or
          </Label>
          <input
            id="cert-file"
            type="file"
            accept=".pem,.crt,.cer,.der,.csr,.key,.txt"
            className="text-sm"
            onChange={(e) => void loadFile(e.target.files?.[0])}
          />
        </div>
        <Muted>Decoded in this browser; nothing is sent anywhere. Several blocks are read as a chain, in any order.</Muted>
        {hasKey && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            A private key stays in this page, but anything typed into a browser is only as safe as the machine. Use a test key, or your own trusted computer.
          </p>
        )}
        {fileError && <ErrorText>{fileError}</ErrorText>}
        {parsed.error && <ErrorText>{parsed.error}</ErrorText>}
        {text.trim() && !parsed.error && parsed.items.length === 0 && <ErrorText>No PEM blocks found.</ErrorText>}
      </Section>
      {parsed.items.length > 0 && (
        <Section title={`Decoded: ${summary(parsed.items)}`}>
          <Items items={parsed.items} now={now} />
        </Section>
      )}
    </div>
  )
}

const TRUST_TEXT: Record<string, string> = {
  CERT_HAS_EXPIRED: 'a certificate has expired',
  CERT_NOT_YET_VALID: 'a certificate is not valid yet',
  ERR_TLS_CERT_ALTNAME_INVALID: "the host name isn't in the certificate",
  DEPTH_ZERO_SELF_SIGNED_CERT: 'the certificate is self-signed',
  SELF_SIGNED_CERT_IN_CHAIN: 'the chain ends in a root that is not trusted',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'the chain is incomplete: an intermediate certificate is missing',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'the issuer is unknown: a missing intermediate, or a private CA',
  CERT_REVOKED: 'a certificate is revoked',
}

function SiteResult({ r }: { r: TlsResponse }) {
  const [now] = useState(() => Date.now())
  const items = useMemo(() => readItems(readPem(r.chain.join(''))), [r])
  const leaf = items[0]?.kind === 'certificate' ? items[0] : undefined
  const isName = !tryParseIp(r.host)
  const covers = leaf ? coversHost(leaf, r.host) : undefined
  return (
    <div className="space-y-8">
      <Section title="Connection">
        {r.status === 'error' ? (
          <ErrorText>{r.error}</ErrorText>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {r.trusted ? <Badge>Trusted</Badge> : <Badge variant="destructive">Not trusted</Badge>}
              <span className="text-muted-foreground">
                {r.trusted
                  ? 'The chain checks out against the Mozilla root list (as used by Node) for this name.'
                  : `By the Mozilla root list (as used by Node): ${TRUST_TEXT[r.trustError ?? ''] ?? r.trustError ?? 'not trusted'}.`}
              </span>
            </div>
            <FactList
              rows={[
                ['Address', `${r.address}:${r.port}`],
                ['Protocol', r.protocol ?? '—'],
                ['Cipher', r.cipher ?? '—'],
                ['ALPN', r.alpn ?? 'none'],
                [
                  isName ? 'Name in certificate' : 'Address in certificate',
                  covers === undefined ? '—' : covers ? `Yes, ${r.host} is covered` : `No, ${r.host} is not listed`,
                ],
              ]}
            />
          </>
        )}
      </Section>
      {items.length > 0 && (
        <Section title={`Chain sent by the server: ${items.length} certificate${items.length === 1 ? '' : 's'}`}>
          <Muted>Leaf first. The last one may be a root added from the lookup server's own trust store rather than sent by the site.</Muted>
          <Items items={items} now={now} />
        </Section>
      )}
      <CallLog calls={r.calls} />
    </div>
  )
}

function SiteForm({ target, run: runToken }: { target?: { host: string; port: number }; run?: string }) {
  const read = useRequest<TlsResponse>()
  const test = useRequest<TlsProbeResponse>()
  const busy = read.busy || test.busy
  const result = read.result
  const probe = test.result
  const error = read.error ?? test.error
  // One of the two at a time: starting one stops and clears the other.
  const check = async () => {
    if (!target) return
    test.stop()
    test.clear()
    await read.run((signal) => api.tls(target, signal))
  }
  const runProbe = async () => {
    if (!target) return
    read.stop()
    read.clear()
    await test.run((signal) => api.tlsProbe(target, signal))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void check()
  }
  const start = useEffectEvent(() => {
    if (!busy) void check()
  })
  useEffect(() => {
    // Starting a request to the lookup server is the outside effect; its state updates follow from it.
    // oxlint-disable-next-line react/set-state-in-effect
    if (runToken) start()
  }, [runToken])
  return (
    <>
      <form id="tls-check" onSubmit={submit} className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || !target}>
          {read.busy && <Spinner />}
          {read.busy ? 'Connecting…' : 'Read certificate'}
        </Button>
        <Button type="button" variant="outline" disabled={busy || !target} onClick={() => void runProbe()}>
          {test.busy && <Spinner />}
          {test.busy ? 'Testing…' : 'Test versions and ALPN'}
        </Button>
        <Muted>
          {target ? (
            <>
              Makes a TLS handshake with <span className="font-mono text-foreground">{`${target.host}:${target.port}`}</span> from the lookup server; no HTTP
              request.
            </>
          ) : (
            'Enter a host name or public address.'
          )}
        </Muted>
      </form>
      {busy && target && (
        <Pending
          label={read.busy ? `Reading the certificate of ${target.host}:${target.port}` : `Testing ${target.host}:${target.port}:`}
          items={test.busy ? ['TLS 1.0 to 1.3', 'HTTP/2 and HTTP/1.1 (ALPN)', 'HTTP/3 (QUIC)'] : undefined}
          hints={[
            read.busy
              ? { after: 3, text: 'A port that doesn’t answer TLS is given up on after 8 s.' }
              : { after: 3, text: 'Seven handshakes and a QUIC check run together; one that gets no answer is given up on after 6 s.' },
          ]}
          onStop={read.busy ? read.stop : test.stop}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {result && (
        <Stale busy={busy}>
          <SiteResult r={result} />
        </Stale>
      )}
      {probe && (
        <Stale busy={busy}>
          <ProbeResult r={probe} />
        </Stale>
      )}
    </>
  )
}

function SitePanel() {
  const [host, setHost] = useUrlState('host', 'www.microsoft.com')
  const [port, setPort] = useUrlState('port', '443')
  const [run, , clearRun] = useRunRequest('run')
  // A pasted URL ("https://example.com:8443/x") fills in both fields.
  const fromUrl = parseHostPort(host, Number(port) || 443)
  const target = fromUrl && /^\d+$/.test(port) ? { host: fromUrl.host, port: host.includes(':') && !tryParseIp(host) ? fromUrl.port : Number(port) } : undefined
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="host">Host name or address</Label>
          <Input
            id="host"
            form="tls-check"
            className="w-full font-mono sm:w-80"
            value={host}
            onChange={(e) => {
              setHost(e.target.value)
              clearRun()
            }}
            spellCheck={false}
            autoCapitalize="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="port">Port</Label>
          <Input
            id="port"
            form="tls-check"
            className="w-24 font-mono"
            inputMode="numeric"
            value={port}
            onChange={(e) => {
              setPort(e.target.value)
              clearRun()
            }}
          />
        </div>
      </div>
      <Muted>
        Only TLS from the first byte: HTTPS, LDAPS (636), IMAPS (993), SMTPS (465) and the like. Ports that start in plain text and upgrade (SMTP 25 or 587 with
        STARTTLS) aren't supported.
      </Muted>
      <OnlineGate providers={['tls']}>
        {(status) =>
          status.providers.find((p) => p.id === 'tls')?.enabled ? (
            <SiteForm key={target ? `${target.host}:${target.port}` : ''} target={target} run={run} />
          ) : (
            <Muted>{PROVIDERS.tls.name} checks are turned off on this lookup server.</Muted>
          )
        }
      </OnlineGate>
    </div>
  )
}

export default function Certificates() {
  const [mode, setMode] = useUrlState('mode', 'paste')
  return (
    <ToolPage
      title="Certificates"
      description="Decode certificates, chains, signing requests and private keys right here in the browser: names, validity, key, fingerprints, who signed what, and whether a key belongs to a certificate. Convert between PEM, DER, PKCS#7 and PFX, or read the certificate a public site serves, through the opt-in lookup server."
    >
      <Segmented<Mode>
        aria-label="Source"
        value={mode as Mode}
        onChange={setMode}
        options={[
          { value: 'paste', label: 'Paste or drop' },
          { value: 'site', label: 'From a live site' },
          { value: 'convert', label: 'Convert and PFX' },
        ]}
      />
      {mode === 'site' ? (
        <SitePanel />
      ) : mode === 'convert' ? (
        <Suspense fallback={<Muted>Loading the converter…</Muted>}>
          <ConvertPanel />
        </Suspense>
      ) : (
        <PastePanel />
      )}
    </ToolPage>
  )
}
