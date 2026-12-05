import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { classifyIp, formatIp, parseIp, SPECIAL_RANGES, type IpCategory, type SpecialRange } from '@/core/ip'
import { AZURE_RULES_SOURCES } from '@/core/azure/subnet-rules'
import { useRunRequest, useUrlState } from '@/lib/use-url-state'
import { HOST } from '@/lib/quick-open'
import { api, useOnlineLookups } from '@/lib/online'
import { OnlineIpLookup } from './OnlineIpLookup'

const CATEGORY_TEXT: Record<IpCategory, string> = {
  private: 'Private',
  shared: 'Shared (CGNAT)',
  loopback: 'Loopback',
  'link-local': 'Link-local',
  documentation: 'Documentation',
  multicast: 'Multicast',
  reserved: 'Reserved',
  special: 'Special purpose',
  azure: 'Azure platform',
  public: 'Public',
}

function Reference({ r }: { r: SpecialRange }) {
  return r.reference.startsWith('http') ? (
    <a className="underline" href={r.reference} target="_blank" rel="noreferrer">
      Microsoft docs
    </a>
  ) : (
    <>{r.reference}</>
  )
}

function RangeTable({ ranges }: { ranges: SpecialRange[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Range</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Source</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ranges.map((r) => (
          <TableRow key={r.cidrText}>
            <TableCell className="font-mono">{r.cidrText}</TableCell>
            <TableCell>
              {r.name}
              {r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <Reference r={r} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export default function WhatIsThisIp() {
  const [input, setInput] = useUrlState('ip', '168.63.129.16')
  const [run, requestRun, clearRun] = useRunRequest('lookup')
  const online = useOnlineLookups()
  const [meRequest] = useRunRequest('me')
  const [me, setMe] = useState<{ busy?: boolean; ip?: string; error?: string }>({})
  let error: string | undefined
  let result: ReturnType<typeof classifyIp> | undefined
  let formatted = ''
  try {
    const addr = parseIp(input)
    formatted = formatIp(addr)
    result = classifyIp(addr)
  } catch (e) {
    error = (e as Error).message
  }

  const isPublic = result?.category === 'public'
  const host = !result && HOST.test(input.trim()) ? input.trim().replace(/\.$/, '') : undefined
  // Asks the lookup server which address this browser comes from, then runs the lookups on it.
  const findMe = async () => {
    setMe({ busy: true })
    try {
      const { ip } = await api.whoami()
      setMe({ ip })
      setInput(ip)
      if (classifyIp(parseIp(ip)).category === 'public') requestRun()
      else clearRun()
    } catch (e) {
      setMe({ error: (e as Error).message })
    }
  }
  // From the command palette (?me=1); with lookups off, the page says how to turn them on instead.
  // Once per request, also when React runs the effect twice in development.
  const handledMe = useRef<string>(undefined)
  const onMeRequest = useEffectEvent(() => {
    if (!online || handledMe.current === meRequest) return
    handledMe.current = meRequest
    void findMe()
  })
  useEffect(() => {
    // Asking the lookup server is the outside effect; its state updates follow from it.
    // oxlint-disable-next-line react/set-state-in-effect
    if (meRequest) onMeRequest()
  }, [meRequest])
  const meOff = !!meRequest && !online

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (isPublic && online) requestRun()
  }

  return (
    <ToolPage
      title="What is this IP?"
      description="Which special-purpose range an address belongs to: private, CGNAT, link-local, documentation, Azure platform and more. For a public address, optional online lookups add location, cloud provider and service tag, owner, reverse DNS and reputation."
    >
      <form onSubmit={submit} className="max-w-md space-y-2">
        <Label htmlFor="ip">IPv4 or IPv6 address</Label>
        <div className="flex gap-2">
          <Input
            id="ip"
            className="font-mono"
            value={input}
            onChange={(e) => {
              setInput(e.target.value)
              setMe({})
              clearRun()
            }}
            aria-invalid={!!error && !host}
            aria-describedby="ip-hint"
            spellCheck={false}
            autoCapitalize="off"
          />
          <Tip
            content={
              online
                ? 'Asks the lookup server which address your request comes from: your public address, or your VPN or proxy. Nothing else is contacted.'
                : 'Needs the lookup server: turn on online lookups (bottom left) first.'
            }
          >
            {/* A span keeps the hint working while the button is disabled. */}
            <span className="shrink-0">
              <Button type="button" variant="outline" onClick={() => void findMe()} disabled={!online || me.busy}>
                {me.busy ? 'Asking…' : 'My IP'}
              </Button>
            </span>
          </Tip>
        </div>
        {me.error && <ErrorText>{me.error}</ErrorText>}
        {meOff && <ErrorText>Turn on online lookups (bottom left), then press My IP: the lookup server tells you which address you come from.</ErrorText>}
        {me.ip && me.ip === input && (
          <p className="text-sm">
            This is the address the lookup server sees you coming from
            {result && !isPublic && ': not a public address, so you probably reach the server over a local network or VPN'}.
          </p>
        )}
        {host ? (
          <p className="text-sm">
            That's a host name.{' '}
            <Link className="font-medium underline" to={`/dns?${new URLSearchParams({ name: host, run: '1' })}`}>
              Resolve {host} in DNS
            </Link>
            , then pick an address from the answer.
          </p>
        ) : (
          error && <ErrorText>{error}</ErrorText>
        )}
        <p id="ip-hint" className="text-xs text-muted-foreground">
          {isPublic && online ? 'Press Enter to run the online lookups below.' : 'Results update as you type.'}
        </p>
      </form>

      {result && (
        <Section title="Result">
          <div className="flex items-center gap-3">
            <Badge className="text-sm">{CATEGORY_TEXT[result.category]}</Badge>
            <span className="text-sm">{result.matches[0]?.name ?? 'No special-purpose range: a public (global unicast) address.'}</span>
          </div>
          {result.matches[0]?.note && <Muted>{result.matches[0].note}</Muted>}
          {result.embeddedIpv4 && <Muted>IPv4-mapped IPv6 address for {formatIp(result.embeddedIpv4)}.</Muted>}
          {result.azureDisallowed.length > 0 && (
            <ErrorText>
              Azure does not allow {result.azureDisallowed.map((d) => `${d.cidr} (${d.label})`).join(', ')} in a VNet address space (
              <a className="underline" href={AZURE_RULES_SOURCES.vnetFaq} target="_blank" rel="noreferrer">
                VNet FAQ
              </a>
              ).
            </ErrorText>
          )}
          {result.matches.length > 0 && <RangeTable ranges={result.matches} />}
        </Section>
      )}

      {result && <OnlineIpLookup ip={formatted} isPublic={isPublic} category={CATEGORY_TEXT[result.category]} run={run} />}

      <Section title="All special-purpose ranges">
        <RangeTable ranges={SPECIAL_RANGES} />
      </Section>
    </ToolPage>
  )
}
