import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { evaluateFlow, type Evaluation, type Flow } from '@/core/analyze/nsg-eval'
import { buildEstate } from '@/core/checks'
import { importFile, type Row } from '@/core/imports'
import { tryParseCidr } from '@/core/ip'
import { QUERIES } from '@/tools/queries/library'

const exportsDir = join(import.meta.dirname, '../../../corpus/estate/exports')

function estate(tweak: Partial<Record<string, (rows: Row[]) => Row[]>> = {}) {
  return buildEstate(
    QUERIES.map((q) => {
      const r = importFile(`${q.id}.json`, readFileSync(join(exportsDir, `${q.id}.json`), 'utf8'), QUERIES)
      if ('error' in r) throw new Error(r.error)
      return tweak[q.id] ? { ...r.file, rows: tweak[q.id]!(structuredClone(r.file.rows)) } : r.file
    }),
  )
}

const sample = estate()
const flow = (source: string, destination: string, port: number, protocol: Flow['protocol'] = 'Tcp'): Flow => ({ source, destination, port, protocol })

/** The verdict in one line, and each NSG pass as "direction nsg at: deciding rule". */
function summary(r: Evaluation) {
  const v = r.verdict
  const head =
    v.kind === 'denied'
      ? `denied by ${v.by.nsg.name} / ${v.by.decided?.name ?? 'no rule'}`
      : v.kind === 'unknown'
        ? `unknown: ${v.why}`
        : v.kind === 'error'
          ? `error: ${v.message}`
          : 'allowed'
  const passes =
    'passes' in v ? v.passes.map((p) => `${p.direction} ${p.nsg.name} at ${p.at}: ${p.decided?.name ?? (p.undetermined ? 'undetermined' : 'none')}`) : []
  return [head, ...passes]
}

describe('NSG flow check on the sample estate', () => {
  it('allows spoke2 web to spoke1 app on 8080, by the rule meant for it', () => {
    expect(summary(evaluateFlow(sample, flow('10.102.1.4', '10.101.1.4', 8080)))).toEqual([
      'allowed',
      'Outbound nsg-spoke2-web at subnet snet-web in vnet-spoke2: AllowVnetOutBound',
      'Inbound nsg-spoke1-app at subnet snet-app in vnet-spoke1: allow-app-from-web',
    ])
  })

  it('denies the same flow on 22, naming the rule', () => {
    expect(summary(evaluateFlow(sample, flow('10.102.1.4', '10.101.1.4', 22)))[0]).toBe('denied by nsg-spoke1-app / deny-all-inbound')
  })

  it("checks a NIC's NSG before its subnet's on the way out", () => {
    expect(summary(evaluateFlow(sample, flow('10.100.4.4', '10.101.1.4', 443)))).toEqual([
      'allowed',
      'Outbound nsg-vm-jump at NIC nic-hub-jump01: AllowVnetOutBound',
      'Outbound nsg-hub-shared at subnet snet-shared in vnet-hub: AllowVnetOutBound',
      'Inbound nsg-spoke1-app at subnet snet-app in vnet-spoke1: allow-https-from-hub',
    ])
  })

  it("checks a subnet's NSG before the NIC's on the way in, from on-prem", () => {
    const r = evaluateFlow(sample, flow('192.168.10.5', '10.100.4.4', 22))
    expect(summary(r)).toEqual([
      'allowed',
      'Inbound nsg-hub-shared at subnet snet-shared in vnet-hub: AllowVnetInBound',
      'Inbound nsg-vm-jump at NIC nic-hub-jump01: allow-ssh-from-dc1',
    ])
    expect(r.notes).toContain('The source 192.168.10.5 is in no imported VNet, so no NSG applies on its side.')
  })

  it('tells the Internet tag from VirtualNetwork, even with a 0.0.0.0/0 route widening the latter', () => {
    expect(summary(evaluateFlow(sample, flow('203.0.113.9', '10.102.1.4', 443)))).toEqual([
      'allowed',
      'Inbound nsg-spoke2-web at subnet snet-web in vnet-spoke2: allow-https-internet',
    ])
    expect(summary(evaluateFlow(sample, flow('203.0.113.9', '10.101.1.4', 443)))[0]).toBe('denied by nsg-spoke1-app / deny-all-inbound')
  })

  it('lists the rules checked before the deciding one, with why each passed by', () => {
    const r = evaluateFlow(sample, flow('10.102.1.4', '10.101.2.4', 1433))
    expect(summary(r)[0]).toBe('denied by nsg-spoke1-data / deny-vnet-inbound')
    const inbound = r.verdict.kind === 'denied' ? r.verdict.by.checked : []
    expect(inbound.map((c) => [c.rule.name, c.outcome, c.reason])).toEqual([
      ['allow-sql-from-app', 'no', 'source: 10.102.1.4 is not in 10.101.1.0/24'],
      ['deny-vnet-inbound', 'match', undefined],
    ])
  })

  it('refuses what is not an address, or mixes versions', () => {
    expect(summary(evaluateFlow(sample, flow('vm01', '10.101.1.4', 22)))[0]).toBe('error: Source "vm01" is not an IP address.')
    expect(summary(evaluateFlow(sample, flow('10.102.1.4', '2001:db8:102:1::4', 22)))[0]).toBe('error: Source and destination are different IP versions.')
  })
})

describe('what the imports cannot tell', () => {
  const STORAGE = '198.51.100.0/24'
  const withRule = (props: Record<string, unknown>) =>
    estate({
      nsgs: (rows) =>
        rows.map((r) =>
          r.nsg === 'nsg-spoke1-app'
            ? {
                ...r,
                rules: [
                  {
                    name: 'allow-from-storage',
                    properties: {
                      protocol: 'Tcp',
                      sourcePortRange: '*',
                      destinationPortRange: '443',
                      destinationAddressPrefix: '*',
                      access: 'Allow',
                      direction: 'Inbound',
                      priority: 90,
                      ...props,
                    },
                  },
                  ...(r.rules as unknown[]),
                ],
              }
            : r,
        ),
    })

  it('resolves service tags through the loaded list, and says so when there is none', () => {
    const e = withRule({ sourceAddressPrefix: 'Storage' })
    const f = flow('198.51.100.7', '10.101.1.4', 443)
    expect(summary(evaluateFlow(e, f))[0]).toBe(
      'unknown: nsg-spoke1-app: allow-from-storage (90) source: Storage is a service tag and no service tag list is loaded',
    )
    const tags = (t: string) => (t === 'Storage' ? [tryParseCidr(STORAGE)!] : undefined)
    expect(summary(evaluateFlow(e, f, tags))).toEqual(['allowed', 'Inbound nsg-spoke1-app at subnet snet-app in vnet-spoke1: allow-from-storage'])
    expect(summary(evaluateFlow(e, flow('203.0.113.9', '10.101.1.4', 443), tags))[0]).toBe('denied by nsg-spoke1-app / deny-all-inbound')
  })

  it('stops at a rule with application security groups', () => {
    const e = withRule({ sourceAddressPrefix: '*', sourceApplicationSecurityGroups: [{ id: '/x/asg-web' }] })
    expect(summary(evaluateFlow(e, flow('10.102.1.4', '10.101.1.4', 443)))[0]).toBe(
      'unknown: nsg-spoke1-app: allow-from-storage (90) uses application security groups, which the imports do not resolve',
    )
  })

  it('skips port checks for ICMP and matches protocols', () => {
    expect(summary(evaluateFlow(sample, flow('10.101.1.4', '10.102.1.4', 0, 'Icmp')))).toEqual([
      'allowed',
      'Outbound nsg-spoke1-app at subnet snet-app in vnet-spoke1: AllowVnetOutBound',
      'Inbound nsg-spoke2-web at subnet snet-web in vnet-spoke2: allow-icmp-vnet',
    ])
  })
})
