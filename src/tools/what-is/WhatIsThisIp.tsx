import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { classifyIp, formatIp, parseIp, SPECIAL_RANGES, type IpCategory, type SpecialRange } from '@/core/ip'
import { AZURE_RULES_SOURCES } from '@/core/azure/subnet-rules'
import { useRunRequest, useUrlState } from '@/lib/use-url-state'
import { HOST } from '@/lib/quick-open'
import { useOnlineLookups } from '@/lib/online'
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
        <Input
          id="ip"
          className="font-mono"
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            clearRun()
          }}
          aria-invalid={!!error && !host}
          aria-describedby="ip-hint"
          spellCheck={false}
          autoCapitalize="off"
        />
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
