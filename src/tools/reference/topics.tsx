import { useState } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Segmented } from '@/components/segmented'
import { Muted, Section } from '@/components/tool-page'
import { RfcText } from '@/components/rfc-text'
import { AZURE_IPV4_MAX_PREFIX, AZURE_IPV4_MIN_PREFIX } from '@/core/azure/subnet-rules'
import { IPV6_PREFIXES, ipv4Sizes, SPECIAL_RANGES, subnets64 } from '@/core/ip'
import { ICMP_TYPES, ICMPV6_TYPES, type IcmpType } from '@/core/net/icmp'
import { RangeTable } from '@/tools/what-is/RangeTable'

const n = (v: bigint) => v.toLocaleString('en-US')
export function SubnetSizes() {
  return (
    <div className="space-y-10">
      <Section title="IPv4 subnet sizes">
        <Muted>
          Usable counts drop the network and broadcast addresses (a /31 keeps both, <RfcText text="RFC 3021" />
          ). An Azure subnet loses five instead: the first four and the last, and only /{AZURE_IPV4_MAX_PREFIX} to /{AZURE_IPV4_MIN_PREFIX} are allowed.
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
                <TableCell className="whitespace-nowrap">
                  <RfcText text={p.reference ?? ''} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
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
      <Muted>The same list IP lookup checks an address against.</Muted>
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
              <TableCell className="text-sm whitespace-nowrap">
                <RfcText text={t.reference} />
              </TableCell>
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
