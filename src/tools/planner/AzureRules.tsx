import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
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
import { SPECIAL_RANGES } from '@/core/ip'
import { RangeTable } from '@/tools/what-is/RangeTable'

const docs = (href: string, text = 'docs') => (
  <a className="underline" href={href} target="_blank" rel="noreferrer">
    {text}
  </a>
)

/** Every Azure special subnet with its size and rules, the addresses Azure reserves, and the ranges a VNet can't use. */
export function AllAzureRules() {
  return (
    <div className="space-y-10">
      <Section title="Subnets Azure services need">
        <Muted>
          Checked against Microsoft docs on {AZURE_RULES_LAST_CHECKED}. The same rules drive this planner's checks. Subnet sizes in a VNet: /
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
