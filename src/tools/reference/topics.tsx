import { useState } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Segmented } from '@/components/segmented'
import { FactList, Muted, Section } from '@/components/tool-page'
import {
  AZURE_IPV4_MAX_PREFIX,
  AZURE_IPV4_MIN_PREFIX,
  AZURE_IPV6_SUBNET_PREFIX,
  AZURE_RESERVED_ADDRESSES,
  AZURE_RULES_LAST_CHECKED,
  AZURE_RULES_SOURCES,
  AZURE_VNET_DISALLOWED,
  SUBNET_PURPOSES,
} from '@/core/azure/subnet-rules'
import { IPV6_PREFIXES, ipv4Sizes, SPECIAL_RANGES, subnets64 } from '@/core/ip'
import { ICMP_TYPES, ICMPV6_TYPES, type IcmpType } from '@/core/net/icmp'
import { RangeTable } from '@/tools/what-is/RangeTable'

const n = (v: bigint) => v.toLocaleString('en-US')
const docs = (href: string, text = 'docs') => (
  <a className="underline" href={href} target="_blank" rel="noreferrer">
    {text}
  </a>
)

export function SubnetSizes() {
  return (
    <div className="space-y-10">
      <Section title="IPv4 subnet sizes">
        <Muted>
          Usable counts drop the network and broadcast addresses (a /31 keeps both, RFC 3021). An Azure subnet loses five instead: the first four and the last,
          and only /{AZURE_IPV4_MAX_PREFIX} to /{AZURE_IPV4_MIN_PREFIX} are allowed.
        </Muted>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Prefix</TableHead>
              <TableHead>Mask</TableHead>
              <TableHead>Wildcard</TableHead>
              <TableHead className="text-right">Addresses</TableHead>
              <TableHead className="text-right">Usable</TableHead>
              <TableHead className="text-right">In Azure</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="font-mono">
            {ipv4Sizes().map((r) => (
              <TableRow key={r.prefix}>
                <TableCell>/{r.prefix}</TableCell>
                <TableCell>{r.mask}</TableCell>
                <TableCell>{r.wildcard}</TableCell>
                <TableCell className="text-right">{n(r.addresses)}</TableCell>
                <TableCell className="text-right">{n(r.usable)}</TableCell>
                <TableCell className="text-right">
                  {r.azureUsable === undefined ? <span className="text-muted-foreground">—</span> : n(r.azureUsable)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
      <Section title="IPv6 prefix lengths">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Prefix</TableHead>
              <TableHead className="text-right">/64 subnets</TableHead>
              <TableHead>Used for</TableHead>
              <TableHead>Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {IPV6_PREFIXES.map((p) => (
              <TableRow key={p.prefix}>
                <TableCell className="font-mono">/{p.prefix}</TableCell>
                <TableCell className="text-right font-mono">{p.prefix <= 64 ? n(subnets64(p.prefix)) : '—'}</TableCell>
                <TableCell className="whitespace-normal">{p.use}</TableCell>
                <TableCell className="whitespace-nowrap">{p.reference ?? ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </div>
  )
}

export function AzureSubnets() {
  return (
    <div className="space-y-10">
      <Section title="Subnets Azure services need">
        <Muted>
          Checked against Microsoft docs on {AZURE_RULES_LAST_CHECKED}. The same rules drive the network planner's warnings. Subnet sizes in a VNet: /
          {AZURE_IPV4_MAX_PREFIX} to /{AZURE_IPV4_MIN_PREFIX} for IPv4, exactly /{AZURE_IPV6_SUBNET_PREFIX} for IPv6 (
          {docs(AZURE_RULES_SOURCES.vnetFaq, 'VNet FAQ')}).
        </Muted>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>For</TableHead>
              <TableHead>Subnet name</TableHead>
              <TableHead>Size</TableHead>
              <TableHead>Rules</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {SUBNET_PURPOSES.filter((p) => p.id !== 'workload').map((p) => (
              <TableRow key={p.id} className="align-top">
                <TableCell>
                  {p.label}
                  <span className="block text-xs">{docs(p.source)}</span>
                </TableCell>
                <TableCell className="font-mono">{p.requiredName ?? <span className="font-sans text-muted-foreground">any</span>}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="font-mono">/{p.minPrefix}</span> or larger
                  {p.maxPrefix !== undefined && (
                    <>
                      , up to <span className="font-mono">/{p.maxPrefix}</span>
                    </>
                  )}
                  {p.recommendedPrefix !== undefined && (
                    <span className="block text-xs text-muted-foreground">
                      Recommended /{p.recommendedPrefix}: {p.recommendedWhy}
                    </span>
                  )}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <ul className="list-disc space-y-0.5 pl-4 text-sm">
                    {p.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
      <div className="grid gap-10 lg:grid-cols-2">
        <Section title="Reserved in every subnet">
          <FactList rows={AZURE_RESERVED_ADDRESSES.map((a) => [a.offset === -1 ? 'Last (x.255 in a /24)' : `x.${a.offset}`, a.use])} />
          <Muted>So a /24 has 251 addresses for resources, and a /29 has 3.</Muted>
        </Section>
        <Section title="Not allowed in a VNet's address space">
          <FactList rows={AZURE_VNET_DISALLOWED.map((d) => [d.cidr, d.label])} />
        </Section>
      </div>
      <Section title="Azure's fixed addresses">
        <RangeTable ranges={SPECIAL_RANGES.filter((r) => r.category === 'azure')} />
      </Section>
    </div>
  )
}

export function SpecialRanges() {
  const [version, setVersion] = useState<'4' | '6'>('4')
  return (
    <Section title="Special-purpose ranges">
      <Segmented<'4' | '6'>
        aria-label="IP version"
        value={version}
        onChange={setVersion}
        options={[
          { value: '4', label: 'IPv4' },
          { value: '6', label: 'IPv6' },
        ]}
      />
      <RangeTable ranges={SPECIAL_RANGES.filter((r) => r.cidr.version === Number(version))} />
      <Muted>The same list What is this IP? checks an address against.</Muted>
    </Section>
  )
}

function IcmpTable({ title, types }: { title: string; types: IcmpType[] }) {
  return (
    <Section title={title}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14">Type</TableHead>
            <TableHead>Message and codes</TableHead>
            <TableHead>Why it matters</TableHead>
            <TableHead>Source</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {types.map((t) => (
            <TableRow key={t.type} className="align-top">
              <TableCell className="font-mono">{t.type}</TableCell>
              <TableCell className="whitespace-normal">
                {t.name}
                {t.codes && (
                  <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    {t.codes.map((c) => (
                      <li key={c.code}>
                        <span className="font-mono">code {c.code}</span>: {c.name}
                      </li>
                    ))}
                  </ul>
                )}
              </TableCell>
              <TableCell className="text-sm whitespace-normal">{t.note ?? ''}</TableCell>
              <TableCell className="text-sm whitespace-nowrap">{t.reference}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  )
}

export function Icmp() {
  return (
    <div className="space-y-10">
      <IcmpTable title="ICMP (IPv4, protocol 1)" types={ICMP_TYPES} />
      <IcmpTable title="ICMPv6 (protocol 58)" types={ICMPV6_TYPES} />
    </div>
  )
}
