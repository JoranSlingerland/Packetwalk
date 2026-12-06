import { describe, expect, it } from 'vitest'
import { parsePlan } from '@/core/plan'
import { formatCidr } from '@/core/ip'

const kinds = (text: string) => parsePlan(text).lines.map((l) => l.kind)
const errors = (text: string) => parsePlan(text).lines.flatMap((l) => (l.error ? [`${l.line + 1}: ${l.error}`] : []))

describe('parsePlan', () => {
  it('reads the simplest plan: a prefix and name-hosts lines', () => {
    const doc = parsePlan('10.20.0.0/24\nweb 100\napp 50\n')
    expect(kinds('10.20.0.0/24\nweb 100\napp 50\n')).toEqual(['network', 'subnet', 'subnet', 'blank'])
    expect(doc.networks).toHaveLength(1)
    expect(doc.networks[0]!.role).toBe('network')
    expect(doc.networks[0]!.spaces.map(formatCidr)).toEqual(['10.20.0.0/24'])
    expect(doc.networks[0]!.subnets.map((s) => [s.name, s.size])).toEqual([
      ['web', { kind: 'hosts', hosts: 100n }],
      ['app', { kind: 'hosts', hosts: 50n }],
    ])
  })

  it('reads supernet, avoid, hub and spoke lines, sizes, addresses and purposes', () => {
    const doc = parsePlan(`supernet 10.20.0.0/16
avoid 10.0.0.0/16, 192.168.0.0/16  # on-prem
hub vnet-hub /22
  GatewaySubnet /27
  snet-dns 10.20.1.0/28 dns-inbound
spoke vnet-prod 10.20.16.0/20 10.21.0.0/24
  web 120`)
    expect(formatCidr(doc.supernet!.cidr)).toBe('10.20.0.0/16')
    expect(doc.avoid.map((a) => formatCidr(a.cidr))).toEqual(['10.0.0.0/16', '192.168.0.0/16'])
    const [hub, spoke] = doc.networks
    expect(hub).toMatchObject({ role: 'hub', name: 'vnet-hub', size: 22, spaces: [] })
    expect(hub!.subnets.map((s) => s.size.kind)).toEqual(['prefix', 'address'])
    expect(hub!.subnets[1]!.purpose).toBe('dns-inbound')
    expect(spoke!.spaces.map(formatCidr)).toEqual(['10.20.16.0/20', '10.21.0.0/24'])
    expect(spoke!.subnets[0]!.line).toBe(6)
    expect(errors('supernet 10.20.0.0/16')).toEqual([])
  })

  it('keeps token positions for highlighting, comments included', () => {
    const line = parsePlan('  web 120 # front end').lines[0]!
    expect(line.tokens.map((t) => [t.kind, line.text.slice(t.from, t.to)])).toEqual([
      ['name', 'web'],
      ['hosts', '120'],
      ['comment', '# front end'],
    ])
    expect(parsePlan('# just a note').lines[0]!.kind).toBe('comment')
  })

  it('treats an indented prefix as a subnet and an unindented one as a network', () => {
    const doc = parsePlan('10.0.0.0/24\n  10.0.0.0/26\n10.1.0.0/24')
    expect(doc.networks.map((n) => n.spaces.map(formatCidr).join())).toEqual(['10.0.0.0/24', '10.1.0.0/24'])
    expect(doc.networks[0]!.subnets[0]!.name).toBeUndefined()
  })

  it('reads split lines by count or by size', () => {
    expect(parsePlan('10.0.0.0/24\nsplit into 4').networks[0]!.split!.by).toEqual({ kind: 'count', count: 4 })
    expect(parsePlan('10.0.0.0/24\nsplit into /26').networks[0]!.split!.by).toEqual({ kind: 'prefix', prefix: 26 })
    // "split" followed by a size is just a subnet called split
    expect(parsePlan('10.0.0.0/24\nsplit 20').networks[0]!.subnets[0]!.name).toBe('split')
  })

  it('reads IPv6', () => {
    const doc = parsePlan('2001:db8::/48\nlan /64')
    expect(doc.networks[0]!.spaces[0]!.version).toBe(6)
  })

  it('says what is wrong on the line, and keeps the rest', () => {
    expect(errors('web 100')).toEqual(['1: Start with a network for this subnet, e.g. 10.0.0.0/24 or vnet my-vnet 10.0.0.0/16'])
    expect(errors('10.0.0.0/24\nweb')).toEqual(['2: Add a size after web: hosts (120), a prefix (/26) or an address (10.0.1.0/26)'])
    expect(errors('10.0.0.1/24')).toEqual(['1: 10.0.0.1/24 has host bits set; did you mean 10.0.0.0/24?'])
    expect(errors('10.0.0.0/24\nweb 10 frontend')[0]).toMatch(/^2: "frontend" is not a purpose/)
    expect(errors('supernet 10.0.0.0/8\nsupernet 10.1.0.0/16')).toEqual(['2: There is already a supernet on line 1'])
    expect(errors('vnet a /22 10.0.0.0/24')).toEqual(['1: Give a network either addresses or one size, not both'])
    expect(errors('10.0.0.0/24\nsplit into lots')).toEqual(['2: Say how: split into 4, or split into /26'])
    const doc = parsePlan('10.0.0.0/24\nweb\napp 50')
    expect(doc.networks[0]!.subnets.map((s) => s.name)).toEqual(['app'])
  })
})
