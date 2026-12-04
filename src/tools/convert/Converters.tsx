import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CopyButton } from '@/components/copy-button'
import type { ReactNode } from 'react'
import { ErrorText, FactList, Section, ToolPage } from '@/components/tool-page'
import { formatIp, hostMaskOf, maskOf, parseIp, parseMaskInput, sizeOf, toBinary, toHex, toReverseDns, type IpAddress } from '@/core/ip'
import { useUrlState } from '@/lib/use-url-state'

function Copyable({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span>{value}</span>
      <CopyButton text={value} label="" />
    </span>
  )
}

function MaskConverter() {
  const [input, setInput] = useUrlState('mask', '255.255.240.0')
  let rows: [string, string][] = []
  let error: string | undefined
  try {
    const m = parseMaskInput(input)
    const mask = { version: m.version, value: maskOf(m.version, m.prefix) }
    const wildcard = { version: m.version, value: hostMaskOf(m.version, m.prefix) }
    rows = [
      ['Read as', m.inputKind === 'prefix' ? 'prefix length' : m.inputKind],
      ['Prefix', `/${m.prefix}`],
      ['Mask', formatIp(mask)],
      ['Wildcard', formatIp(wildcard)],
      ['Addresses', sizeOf({ version: m.version, network: 0n, prefix: m.prefix }).toLocaleString()],
      ['Binary mask', toBinary(mask)],
    ]
  } catch (e) {
    error = (e as Error).message
  }
  return (
    <Section title="Mask, prefix and wildcard">
      <div className="max-w-sm space-y-2">
        <Label htmlFor="mask">Prefix length, mask or wildcard</Label>
        <Input
          id="mask"
          className="font-mono"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-invalid={!!error}
          spellCheck={false}
          placeholder="/20, 255.255.240.0 or 0.0.15.255"
        />
        {error && <ErrorText>{error}</ErrorText>}
      </div>
      {!error && <FactList rows={rows} />}
    </Section>
  )
}

function AddressConverter() {
  const [input, setInput] = useUrlState('ip', '2001:db8:0:0:0:ff00:42:8329')
  let addr: IpAddress | undefined
  let error: string | undefined
  try {
    addr = parseIp(input)
  } catch (e) {
    error = (e as Error).message
  }
  const rows: [string, ReactNode][] = !addr
    ? []
    : addr.version === 6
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
      <div className="max-w-md space-y-2">
        <Label htmlFor="ip">IPv4 or IPv6 address</Label>
        <Input id="ip" className="font-mono" value={input} onChange={(e) => setInput(e.target.value)} aria-invalid={!!error} spellCheck={false} />
        {error && <ErrorText>{error}</ErrorText>}
      </div>
      {!error && <FactList rows={rows} />}
    </Section>
  )
}

export default function Converters() {
  return (
    <ToolPage
      title="Converters"
      description="Masks, prefix lengths and wildcards; address forms in binary, hex, expanded and compressed IPv6, and reverse DNS."
    >
      <div className="space-y-10">
        <MaskConverter />
        <AddressConverter />
      </div>
    </ToolPage>
  )
}
