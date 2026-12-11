import type { ReactNode } from 'react'
import { CopyButton } from '@/components/copy-button'
import { FactList, Muted, Section } from '@/components/tool-page'
import {
  formatCidr,
  formatIp,
  hostMaskOf,
  maskOf,
  rangeToCidrs,
  sizeOf,
  toBinary,
  toHex,
  toReverseDns,
  type IpAddress,
  type IpRange,
  type MaskForms,
} from '@/core/ip'

function Copyable({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span>{value}</span>
      <CopyButton text={value} label="" />
    </span>
  )
}

/** A prefix length, mask or wildcard in all three forms. */
export function MaskFacts({ m }: { m: MaskForms }) {
  const mask = { version: m.version, value: maskOf(m.version, m.prefix) }
  const wildcard = { version: m.version, value: hostMaskOf(m.version, m.prefix) }
  return (
    <Section title="Mask, prefix and wildcard">
      <FactList
        rows={[
          ['Read as', m.inputKind === 'prefix' ? 'prefix length' : m.inputKind],
          ['Prefix', `/${m.prefix}`],
          ['Mask', formatIp(mask)],
          ['Wildcard', formatIp(wildcard)],
          ['Addresses', sizeOf({ version: m.version, network: 0n, prefix: m.prefix }).toLocaleString()],
          ['Binary mask', toBinary(mask)],
        ]}
      />
    </Section>
  )
}

/** One address written every way: binary, hex, expanded or compressed IPv6, reverse DNS. */
export function AddressForms({ addr }: { addr: IpAddress }) {
  const rows: [string, ReactNode][] =
    addr.version === 6
      ? [
          ['Compressed', <Copyable key="c" value={formatIp(addr)} />],
          ['Expanded', <Copyable key="e" value={formatIp(addr, { compress: false })} />],
          ['Binary', toBinary(addr)],
          ['Hex', toHex(addr)],
          ['Reverse DNS', <Copyable key="r" value={toReverseDns(addr)} />],
        ]
      : [
          ['Address', formatIp(addr)],
          ['Binary', toBinary(addr)],
          ['Decimal', addr.value.toString()],
          ['Hex', toHex(addr)],
          ['IPv4-mapped IPv6', <Copyable key="m" value={`::ffff:${formatIp(addr)}`} />],
          ['Reverse DNS', <Copyable key="r" value={toReverseDns(addr)} />],
        ]
  return (
    <Section title="Address forms">
      <FactList rows={rows} />
    </Section>
  )
}

/** The fewest prefixes that cover a range exactly. */
export function RangeCidrs({ range }: { range: IpRange }) {
  const cidrs = rangeToCidrs(range)
  const text = cidrs.map(formatCidr).join('\n')
  return (
    <Section title="Range as prefixes" actions={<CopyButton text={text} />}>
      <Muted>
        {cidrs.length} {cidrs.length === 1 ? 'prefix covers' : 'prefixes cover'} the range exactly.
      </Muted>
      <pre className="max-h-96 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-sm">{text}</pre>
    </Section>
  )
}
