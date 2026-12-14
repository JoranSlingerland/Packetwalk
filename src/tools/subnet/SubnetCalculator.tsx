import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ErrorText, FactList, Muted, Section, ToolPage } from '@/components/tool-page'
import { subnetInfo } from '@/core/ip'
import { azureSubnetInfo } from '@/core/azure/subnet'
import { AZURE_RULES_SOURCES } from '@/core/azure/subnet-rules'
import { useUrlState } from '@/lib/use-url-state'
import { BitRibbon } from '@/components/bit-ribbon'
import { AddressForms, MaskFacts, RangeCidrs } from './forms'
import { readAddressInput, type AddressInput } from './read-input'

export default function SubnetCalculator() {
  const [input, setInput] = useUrlState('cidr', '10.101.1.0/24')

  let error: string | undefined
  let read: AddressInput | undefined
  try {
    read = readAddressInput(input)
  } catch (e) {
    error = (e as Error).message
  }

  const parsed = read?.kind === 'prefix' ? read.parsed : undefined
  const info = parsed && subnetInfo(parsed.cidr)
  const azure = parsed && azureSubnetInfo(parsed.cidr)

  return (
    <ToolPage
      title="Subnet calculator"
      description="Network facts for an IPv4 or IPv6 prefix and how Azure would use it as a subnet; a mask, prefix length or wildcard in all forms; an address in binary, hex and reverse DNS; a range as prefixes."
    >
      <div className="max-w-xl space-y-2">
        <Label htmlFor="cidr">Prefix, address, mask or range</Label>
        <Input
          id="cidr"
          value={input}
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={error ? 'cidr-error' : undefined}
          onChange={(e) => setInput(e.target.value)}
          className="font-mono"
          placeholder="10.0.0.0/24, 2001:db8::1, 255.255.240.0 or 10.0.0.10-10.0.0.100"
        />
        {error && <ErrorText id="cidr-error">{error}</ErrorText>}
        {parsed?.hostBitsSet && info && <Muted>Host bits were set; showing {info.cidr}.</Muted>}
        {read?.kind === 'address' && <Muted>Add a prefix length, such as /24, for the subnet it sits in.</Muted>}
        {read?.kind === 'mask' && read.address && <Muted>Read as a {read.mask.inputKind}; it is also a valid address, shown below.</Muted>}
      </div>

      {read?.kind === 'mask' && (
        <div className="grid gap-x-12 gap-y-8 md:grid-cols-2 2xl:max-w-[75rem]">
          <MaskFacts m={read.mask} />
          {read.address && <AddressForms addr={read.address} />}
        </div>
      )}
      {read?.kind === 'address' && (
        <div className="2xl:max-w-[75rem]">
          <AddressForms addr={read.address} />
        </div>
      )}
      {read?.kind === 'range' && (
        <div className="max-w-xl">
          <RangeCidrs range={read.range} />
        </div>
      )}

      {parsed && <BitRibbon cidr={parsed.cidr} />}

      {info && azure && (
        <div className="grid gap-x-12 gap-y-8 md:grid-cols-2 2xl:max-w-[75rem]">
          <Section title="Subnet">
            <FactList
              rows={[
                ['Network', info.network],
                ...(info.broadcast ? ([['Broadcast', info.broadcast]] as [string, string][]) : []),
                ['First usable', info.firstUsable],
                ['Last usable', info.lastUsable],
                ['Mask', info.mask],
                ['Wildcard', info.wildcard],
                ['Total addresses', info.total.toLocaleString()],
                ['Usable hosts', info.usable.toLocaleString()],
              ]}
            />
          </Section>

          <Section title="As an Azure subnet">
            {azure.problems.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
                {azure.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : azure.usable === undefined ? (
              <Muted>Valid size for an Azure IPv6 subnet.</Muted>
            ) : (
              <>
                <FactList
                  rows={[
                    ['Usable hosts', azure.usable?.toLocaleString()],
                    ['First usable', azure.firstUsable],
                    ['Last usable', azure.lastUsable],
                  ]}
                />
                <div className="space-y-1 text-sm">
                  <p className="text-muted-foreground">Reserved by Azure</p>
                  <FactList
                    rows={azure.reserved.map((r) => [
                      r.address,
                      <span key={r.address} className="font-sans">
                        {r.use}
                      </span>,
                    ])}
                  />
                </div>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              Rules from the{' '}
              <a className="underline" href={AZURE_RULES_SOURCES.vnetFaq} target="_blank" rel="noreferrer">
                Azure VNet FAQ
              </a>
              .
            </p>
          </Section>
          <AddressForms addr={parsed.address} />
        </div>
      )}
    </ToolPage>
  )
}
