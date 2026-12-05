import { useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { CopyButton } from '@/components/copy-button'
import { Segmented } from '@/components/segmented'
import { ErrorText, Muted, Section } from '@/components/tool-page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { keyMatches, label, toPem } from '@/core/cert'
import {
  buildPfx,
  buildPkcs7,
  certsPem,
  keyEncryptedPem,
  keyPkcs8Pem,
  keyTraditionalPem,
  orderChain,
  PFX_PROFILES,
  readFile,
  readText,
  type CertEntry,
  type Material,
  type PfxProfile,
} from '@/core/cert/convert'

function save(name: string, data: Uint8Array | string) {
  const blob = new Blob([data as BlobPart], { type: typeof data === 'string' ? 'application/x-pem-file' : 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function read(text: string, file: { name: string; bytes: Uint8Array } | undefined, password: string): { m?: Material; error?: string } {
  try {
    const parts = [file ? readFile(file.bytes, password) : undefined, text.trim() ? readText(text, password) : undefined].filter((x): x is Material => !!x)
    if (parts.length === 0) return {}
    return {
      m: {
        certs: orderChain(parts.flatMap((p) => p.certs)),
        key: parts.find((p) => p.key)?.key,
        friendlyName: parts.find((p) => p.friendlyName)?.friendlyName,
        notes: parts.flatMap((p) => p.notes),
      },
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

const role = (e: CertEntry, i: number) => (e.cert.selfIssued ? 'Root' : i === 0 && !e.cert.isCa ? 'Leaf' : e.cert.isCa ? 'Intermediate' : 'Certificate')

/** Which certificate the key belongs to, by index; -1 when none, undefined while checking. */
function useKeyOwner(m: Material | undefined) {
  const [owner, setOwner] = useState<{ for: Material; index: number }>()
  useEffect(() => {
    if (!m?.key) return
    let live = true
    const key = m.key
    const run = async () => {
      const r = await Promise.all(m.certs.map((c) => keyMatches(key, c.cert.publicKey)))
      if (live) setOwner({ for: m, index: r.indexOf('match') })
    }
    void run()
    return () => {
      live = false
    }
  }, [m])
  return owner && owner.for === m ? owner.index : undefined
}

interface Output {
  file: string
  what: string
  cmd: string
  data: () => Uint8Array | string
  text?: string
}

function OutputRow({ o }: { o: Output }) {
  return (
    <li className="space-y-1 border-b py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-medium">{o.file}</span>
        <span className="text-sm text-muted-foreground">{o.what}</span>
        <span className="ml-auto flex gap-1">
          {o.text !== undefined && <CopyButton text={o.text} />}
          <Button type="button" variant="outline" size="sm" onClick={() => save(o.file, o.data())}>
            <Download />
            Download
          </Button>
        </span>
      </div>
      <code className="block font-mono text-xs break-all text-muted-foreground">$ {o.cmd}</code>
    </li>
  )
}

function PfxBuilder({ certs, m }: { certs: CertEntry[]; m: Material }) {
  const [password, setPassword] = useState('')
  const [name, setName] = useState(m.friendlyName ?? (certs[0] ? label(certs[0].cert) : ''))
  const [profile, setProfile] = useState<PfxProfile>('modern')
  const [withChain, setWithChain] = useState(true)
  const [error, setError] = useState<string>()
  const chosen = withChain ? certs : certs.slice(0, 1)
  const build = () => {
    setError(undefined)
    try {
      save(
        'certificate.pfx',
        buildPfx(
          chosen.map((c) => c.der),
          m.key,
          { password, profile, friendlyName: name },
        ),
      )
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const cmd = [
    'openssl pkcs12 -export',
    m.key && '-inkey key.pem',
    '-in cert.pem',
    withChain && certs.length > 1 && '-certfile chain.pem',
    name && `-name "${name.replace(/"/g, '')}"`,
    profile === 'legacy' && '-keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1',
    !password && '-passout pass:',
    '-out certificate.pfx',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="pfx-password" className="text-xs text-muted-foreground">
            New PFX password (optional)
          </Label>
          <Input
            id="pfx-password"
            type="password"
            autoComplete="new-password"
            className="w-56"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pfx-name" className="text-xs text-muted-foreground">
            Friendly name
          </Label>
          <Input id="pfx-name" className="w-64" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <label className="mb-2 flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={withChain} onChange={(e) => setWithChain(e.target.checked)} disabled={certs.length < 2} />
          Include the chain ({certs.length - 1} more)
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<PfxProfile>
          aria-label="Encryption"
          value={profile}
          onChange={setProfile}
          options={(Object.keys(PFX_PROFILES) as PfxProfile[]).map((p) => ({ value: p, label: PFX_PROFILES[p].label }))}
        />
        <Muted>{PFX_PROFILES[profile].detail}</Muted>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={build}>
          <Download />
          Download certificate.pfx
        </Button>
        {!m.key && <span className="text-sm text-amber-700 dark:text-amber-400">No key loaded: the PFX will only hold certificates.</span>}
        {m.key && !password && <span className="text-sm text-amber-700 dark:text-amber-400">No password: anyone who gets the file can use the key.</span>}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <code className="block font-mono text-xs break-all text-muted-foreground">$ {cmd}</code>
    </div>
  )
}

function KeyEncrypt({ m }: { m: Material }) {
  const [password, setPassword] = useState('')
  return (
    <div className="flex flex-wrap items-end gap-3 py-3">
      <div className="space-y-1">
        <Label htmlFor="key-password" className="text-xs text-muted-foreground">
          Password for key-encrypted.pem
        </Label>
        <Input id="key-password" type="password" autoComplete="new-password" className="w-56" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mb-0.5"
        disabled={!password}
        onClick={() => save('key-encrypted.pem', keyEncryptedPem(m.key!, password))}
      >
        <Download />
        Download
      </Button>
      <code className="mb-1 block w-full font-mono text-xs break-all text-muted-foreground">
        $ openssl pkcs8 -topk8 -v2 aes-256-cbc -v2prf hmacWithSHA256 -in key.pem -out key-encrypted.pem
      </code>
    </div>
  )
}

export default function ConvertPanel() {
  const [text, setText] = useState('')
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array }>()
  const [password, setPassword] = useState('')
  const [fileError, setFileError] = useState<string>()
  const { m, error } = useMemo(() => read(text, file, password), [text, file, password])
  const owner = useKeyOwner(m)

  const loadFile = async (f?: File) => {
    if (!f) return
    setFileError(undefined)
    if (f.size > 1_000_000) return setFileError('That file is over 1 MB; certificates and PFX files are a few KB.')
    setFile({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })
  }

  // The certificate the key belongs to goes first, with its chain after it.
  const certs = m && owner !== undefined && owner > 0 ? [m.certs[owner]!, ...m.certs.filter((_, i) => i !== owner)] : (m?.certs ?? [])
  const leaf = certs[0]
  const rest = certs.slice(1)

  const outputs: Output[] = []
  if (m && leaf) {
    outputs.push(
      {
        file: 'fullchain.pem',
        what: 'Certificate and chain, leaf first: what nginx, Apache 2.4.8+ and most tools want',
        cmd: 'cat cert.pem chain.pem > fullchain.pem',
        text: certsPem(certs.map((c) => c.der)),
        data: () => certsPem(certs.map((c) => c.der)),
      },
      {
        file: 'cert.pem',
        what: 'The certificate alone',
        cmd: 'openssl x509 -in fullchain.pem -out cert.pem',
        text: toPem('CERTIFICATE', leaf.der),
        data: () => toPem('CERTIFICATE', leaf.der),
      },
    )
    if (rest.length > 0)
      outputs.push({
        file: 'chain.pem',
        what: 'The issuing chain without the certificate',
        cmd: "sed '1,/END CERTIFICATE/d' fullchain.pem > chain.pem",
        text: certsPem(rest.map((c) => c.der)),
        data: () => certsPem(rest.map((c) => c.der)),
      })
    outputs.push(
      {
        file: 'cert.cer',
        what: 'The certificate as binary DER, as Windows and Java often want',
        cmd: 'openssl x509 -in cert.pem -outform der -out cert.cer',
        data: () => leaf.der,
      },
      {
        file: 'chain.p7b',
        what: 'PKCS#7 bundle of all certificates, for Windows and IIS',
        cmd: 'openssl crl2pkcs7 -nocrl -certfile fullchain.pem -outform der -out chain.p7b',
        data: () => buildPkcs7(certs.map((c) => c.der)),
      },
    )
  }
  if (m?.key) {
    const key = m.key
    outputs.push({
      file: 'key.pem',
      what: 'The key as unencrypted PKCS#8 (BEGIN PRIVATE KEY)',
      cmd: 'openssl pkey -in key.pem -out key-pkcs8.pem',
      text: keyPkcs8Pem(key),
      data: () => keyPkcs8Pem(key),
    })
    const traditional = keyTraditionalPem(key)
    if (traditional)
      outputs.push({
        file: key.algorithm === 'RSA' ? 'key-rsa.pem' : 'key-ec.pem',
        what:
          key.algorithm === 'RSA' ? 'The key as PKCS#1 (BEGIN RSA PRIVATE KEY), for older tools' : 'The key as SEC1 (BEGIN EC PRIVATE KEY), for older tools',
        cmd: key.algorithm === 'RSA' ? 'openssl pkey -in key.pem -traditional -out key-rsa.pem' : 'openssl ec -in key.pem -out key-ec.pem',
        text: traditional,
        data: () => traditional,
      })
    if (leaf)
      outputs.push({
        file: 'cert-and-key.pem',
        what: 'Chain and key in one file, as HAProxy and some appliances take',
        cmd: 'cat fullchain.pem key.pem > cert-and-key.pem',
        text: certsPem(certs.map((c) => c.der)) + keyPkcs8Pem(key),
        data: () => certsPem(certs.map((c) => c.der)) + keyPkcs8Pem(key),
      })
  }

  return (
    <div className="space-y-6">
      <Section title="Certificates and key to convert">
        <Textarea
          className="max-h-60 font-mono text-xs"
          rows={8}
          value={text}
          placeholder={'Paste PEM certificates, a chain, a key (encrypted is fine) or a PKCS#7 bundle…'}
          onChange={(e) => setText(e.target.value)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void loadFile(e.dataTransfer.files[0])
          }}
          spellCheck={false}
          aria-label="PEM text"
        />
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <div className="space-y-1">
            <Label htmlFor="convert-file" className="text-xs text-muted-foreground">
              Or a file: .pfx, .p12, .p7b, .pem, .crt, .cer, .der, .key
            </Label>
            <input
              id="convert-file"
              type="file"
              accept=".pfx,.p12,.p7b,.p7c,.pem,.crt,.cer,.der,.key,.txt"
              className="block text-sm"
              onChange={(e) => void loadFile(e.target.files?.[0])}
            />
          </div>
          {file && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setFile(undefined)}>
              Remove {file.name}
            </Button>
          )}
          <div className="space-y-1">
            <Label htmlFor="convert-password" className="text-xs text-muted-foreground">
              Password (for a PFX or encrypted key)
            </Label>
            <Input id="convert-password" type="password" autoComplete="off" className="w-56" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        </div>
        <Muted>
          Everything is converted in this browser; nothing is sent anywhere, and passwords never go in the link. Still, a private key is only as safe as the
          machine it&apos;s typed on.
        </Muted>
        {fileError && <ErrorText>{fileError}</ErrorText>}
        {error && <ErrorText>{error}</ErrorText>}
      </Section>

      {m && (m.certs.length > 0 || m.key) && (
        <Section title="Loaded">
          <ul className="space-y-1 text-sm">
            {certs.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{role(c, i)}</Badge>
                <span className="font-medium">{label(c.cert)}</span>
                <span className="text-muted-foreground">issued by {c.cert.issuer.text}</span>
              </li>
            ))}
            {m.key && (
              <li className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">Key</Badge>
                <span className="font-medium">
                  {m.key.algorithm}
                  {m.key.curve ? ` ${m.key.curve}` : m.key.bits ? ` ${m.key.bits}` : ''}
                </span>
                {owner === undefined && m.certs.length > 0 && <span className="text-muted-foreground">checking…</span>}
                {owner !== undefined && owner >= 0 && <span className="text-muted-foreground">belongs to {label(m.certs[owner]!.cert)}</span>}
                {owner === -1 && m.certs.length > 0 && <span className="text-destructive">doesn&apos;t belong to any of these certificates</span>}
              </li>
            )}
          </ul>
          {m.notes.map((n) => (
            <Muted key={n}>{n}</Muted>
          ))}
        </Section>
      )}

      {outputs.length > 0 && m && (
        <Section title="Files">
          <ul>
            {outputs.map((o) => (
              <OutputRow key={o.file} o={o} />
            ))}
          </ul>
          {m.key && <KeyEncrypt m={m} />}
        </Section>
      )}

      {m && (certs.length > 0 || m.key) && (
        <Section title="PFX / PKCS#12">
          <PfxBuilder key={certs[0] ? label(certs[0].cert) : 'key'} certs={certs} m={m} />
          {owner === -1 && m.certs.length > 0 && <ErrorText>The key doesn&apos;t match any certificate: a PFX built from these won&apos;t work.</ErrorText>}
        </Section>
      )}

      {file && m && (
        <Muted>
          To unpack a PFX with OpenSSL instead: <code className="font-mono">openssl pkcs12 -in {file.name} -nokeys -out fullchain.pem</code> and{' '}
          <code className="font-mono">openssl pkcs12 -in {file.name} -nocerts -noenc -out key.pem</code> (add <code className="font-mono">-legacy</code> for old
          3DES/RC2 files on OpenSSL 3).
        </Muted>
      )}
    </div>
  )
}
