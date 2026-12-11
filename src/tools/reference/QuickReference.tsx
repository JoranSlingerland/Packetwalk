import { useState } from 'react'
import { Link } from 'react-router'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Segmented } from '@/components/segmented'
import { ErrorText, FactList, Muted, Section, ToolPage } from '@/components/tool-page'
import { TOPIC_BY_PROTOCOL } from '@/core/learn/numbers'
import { computeMtu, ENCAPSULATIONS } from '@/core/net/mtu'
import { IP_PROTOCOLS, parsePortQuery, PORTS } from '@/core/net/ports'
import { AZURE_DEFAULT_MTU, AZURE_RULES_SOURCES, AZURE_VPN_MSS_CLAMP, AZURE_VPN_ONPREM_ADVICE } from '@/core/azure/subnet-rules'
import { useUrlState } from '@/lib/use-url-state'
import { Icmp, SpecialRanges, SubnetSizes } from './topics'

function Ports() {
  const [filter, setFilter] = useUrlState('port', '')
  const f = filter.trim().toLowerCase()
  const port = parsePortQuery(f)
  const matchesPort = (range: string, n: number) => {
    const [a, b] = range.split('-').map(Number)
    return n >= a! && n <= (b ?? a!)
  }
  const rows = PORTS.filter((p) => {
    if (!f) return true
    if (port !== undefined) return matchesPort(p.port, port)
    return `${p.service} ${p.note ?? ''} ${p.protocol}`.toLowerCase().includes(f)
  })
  const protocols = IP_PROTOCOLS.filter((p) => !f || String(p.number) === f || p.name.toLowerCase().includes(f))

  return (
    <Section title="Ports and protocols">
      <div className="max-w-xs space-y-2">
        <Label htmlFor="port-filter">Filter by port number or name</Label>
        <Input
          id="port-filter"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="443, ldap, redis…"
          data-arrival-focus={filter ? '' : undefined}
        />
      </div>
      <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Port</TableHead>
              <TableHead>Protocol</TableHead>
              <TableHead>Service</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.port + p.protocol + p.service}>
                <TableCell className="font-mono">{p.port}</TableCell>
                <TableCell>{p.protocol}</TableCell>
                <TableCell>
                  {p.service}
                  {p.note && <span className="text-muted-foreground"> · {p.note}</span>}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-muted-foreground">
                  No match.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>IP protocol</TableHead>
              <TableHead>Name</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {protocols.map((p) => (
              <TableRow key={p.number}>
                <TableCell className="font-mono">{p.number}</TableCell>
                <TableCell>
                  {TOPIC_BY_PROTOCOL[p.number] ? (
                    <Link
                      className="underline-offset-2 hover:underline"
                      to={`/protocols?topic=${TOPIC_BY_PROTOCOL[p.number]}`}
                      title="How it works, step by step"
                    >
                      {p.name}
                    </Link>
                  ) : (
                    p.name
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

function Mtu() {
  const [linkMtu, setLinkMtu] = useUrlState('mtu', String(AZURE_DEFAULT_MTU))
  const [inner, setInner] = useUrlState('inner', '4')
  const [counts, setCounts] = useState<Record<string, number>>({ 'esp-gcm': 1, 'nat-t': 1 })

  const mtu = Number(linkMtu)
  const valid = Number.isInteger(mtu) && mtu >= 68 && mtu <= 65535
  const layers = ENCAPSULATIONS.filter((e) => counts[e.id]).map((e) => ({ ...e, count: counts[e.id] }))
  const result = valid ? computeMtu(mtu, layers, inner === '6' ? 6 : 4) : undefined
  const bump = (id: string, delta: number) => setCounts((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + delta) }))

  return (
    <Section title="MTU and MSS for tunnel overhead">
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full space-y-2 sm:w-auto">
          <Label htmlFor="mtu">Link MTU</Label>
          <Input
            id="mtu"
            className="w-full font-mono sm:w-28"
            value={linkMtu}
            onChange={(e) => setLinkMtu(e.target.value)}
            aria-invalid={!valid}
            inputMode="numeric"
          />
        </div>
        <Segmented
          aria-label="Inner IP version"
          value={inner}
          onChange={setInner}
          options={[
            { value: '4', label: 'Inner IPv4' },
            { value: '6', label: 'Inner IPv6' },
          ]}
        />
      </div>
      {!valid && <ErrorText>MTU must be a whole number from 68 to 65535.</ErrorText>}

      <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Encapsulation</TableHead>
              <TableHead className="text-right">Bytes</TableHead>
              <TableHead className="text-center">Layers</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ENCAPSULATIONS.map((e) => (
              <TableRow key={e.id}>
                <TableCell>
                  {e.name}
                  <span className="block text-xs text-muted-foreground">{e.note}</span>
                </TableCell>
                <TableCell className="text-right font-mono">{e.bytes}</TableCell>
                <TableCell>
                  <div className="flex items-center justify-center gap-1">
                    <Button variant="outline" size="sm" onClick={() => bump(e.id, -1)} disabled={!counts[e.id]} aria-label={`Remove ${e.name}`}>
                      −
                    </Button>
                    <span className="w-6 text-center font-mono">{counts[e.id] ?? 0}</span>
                    <Button variant="outline" size="sm" onClick={() => bump(e.id, 1)} aria-label={`Add ${e.name}`}>
                      +
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <div className="space-y-6">
          {result && (
            <FactList
              rows={[
                ['Overhead', `${result.overhead} bytes`],
                ['Inner MTU', String(result.innerMtu)],
                ['TCP MSS', String(result.mss)],
                ['MSS with timestamps', String(result.mssWithTimestamps)],
              ]}
            />
          )}
          <div className="space-y-2 text-sm">
            <p className="font-medium">Azure</p>
            <FactList
              rows={[
                ['VM default MTU', String(AZURE_DEFAULT_MTU)],
                ['VPN GW MSS, internet IPv4', String(AZURE_VPN_MSS_CLAMP.internetIpv4)],
                ['VPN GW MSS, internet IPv6', String(AZURE_VPN_MSS_CLAMP.internetIpv6)],
                ['VPN GW MSS, ExpressRoute', String(AZURE_VPN_MSS_CLAMP.expressRoute)],
                ['On-prem advice: MSS', String(AZURE_VPN_ONPREM_ADVICE.mss)],
                ['On-prem advice: tunnel MTU', String(AZURE_VPN_ONPREM_ADVICE.tunnelMtu)],
              ]}
            />
            <Muted>
              The gateway clamps MSS in both directions (
              <a className="underline" href={AZURE_RULES_SOURCES.vpnDevices} target="_blank" rel="noreferrer">
                VPN devices
              </a>
              ). The on-prem figures come from{' '}
              <a className="underline" href={AZURE_RULES_SOURCES.tcpTuning} target="_blank" rel="noreferrer">
                TCP/IP performance tuning
              </a>
              ; the two pages differ slightly.
            </Muted>
          </div>
        </div>
      </div>
    </Section>
  )
}

type Topic = 'ports' | 'mtu' | 'sizes' | 'ranges' | 'icmp'

export default function QuickReference() {
  const [topic, setTopic] = useUrlState('topic', 'ports')
  return (
    <ToolPage
      title="Quick reference"
      description="Ports and IP protocols, an MTU and MSS calculator for tunnels, subnet sizes, special-purpose ranges and ICMP types."
    >
      <Segmented<Topic>
        aria-label="Topic"
        value={topic as Topic}
        onChange={setTopic}
        options={[
          { value: 'ports', label: 'Ports' },
          { value: 'mtu', label: 'MTU and MSS' },
          { value: 'sizes', label: 'Subnet sizes' },
          { value: 'ranges', label: 'Special ranges' },
          { value: 'icmp', label: 'ICMP' },
        ]}
      />
      {topic === 'ports' && <Ports />}
      {topic === 'mtu' && <Mtu />}
      {topic === 'sizes' && <SubnetSizes />}
      {topic === 'azure' && (
        <Muted>
          The subnets Azure services need, with their sizes and rules, are now in the{' '}
          <Link to="/network-planner?rules=azure&azure-rules=open" className="underline underline-offset-2 hover:text-foreground">
            Network planner
          </Link>
          , next to the checks that use them.
        </Muted>
      )}
      {topic === 'ranges' && <SpecialRanges />}
      {topic === 'icmp' && <Icmp />}
    </ToolPage>
  )
}
