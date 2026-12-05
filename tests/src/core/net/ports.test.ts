import { describe, expect, it } from 'vitest'
import { findPorts, parsePortList, parsePortQuery, tcpServiceName } from '@/core/net/ports'

describe('parsePortQuery', () => {
  it('reads a port number in the usual spellings', () => {
    expect(parsePortQuery('443')).toBe(443)
    expect(parsePortQuery(' port 3389 ')).toBe(3389)
    expect(parsePortQuery('53/udp')).toBe(53)
    expect(parsePortQuery('TCP/22')).toBe(22)
  })

  it('refuses anything else', () => {
    for (const q of ['', '65536', '10.0.0.1', '443x', 'ldap', '-1']) expect(parsePortQuery(q)).toBeUndefined()
  })
})

describe('findPorts', () => {
  it('finds every entry for a number, ranges included', () => {
    expect(findPorts('443').map((p) => p.service)).toEqual(['HTTPS', 'QUIC / HTTP/3'])
    expect(findPorts('138').map((p) => p.service)).toEqual(['NetBIOS'])
    expect(findPorts('12345')).toEqual([])
  })

  it('finds services by name or note, every word counting', () => {
    expect(findPorts('ldap').map((p) => p.port)).toEqual(['389', '636', '3268-3269'])
    expect(findPorts('azure files').map((p) => p.port)).toEqual(['445'])
    expect(findPorts('r')).toEqual([])
  })
})

describe('parsePortList', () => {
  it('reads lists and ranges, sorted and deduplicated', () => {
    expect(parsePortList('443, 22 80;22\n8000-8002')).toEqual({ ports: [22, 80, 443, 8000, 8001, 8002], invalid: [] })
  })
  it('reports what it cannot read', () => {
    expect(parsePortList('22, ssh, 0, 70000, 90-80')).toEqual({ ports: [22], invalid: ['ssh', '0', '70000', '90-80'] })
  })
  it('names TCP services', () => {
    expect(tcpServiceName(3389)).toBe('RDP')
    expect(tcpServiceName(443)).toBe('HTTPS')
    expect(tcpServiceName(123)).toBeUndefined() // NTP is UDP
  })
})
