import { describe, expect, it } from 'vitest'
import { quickActions, quickOpen, quickOpenHref } from '@/lib/quick-open'

describe('quickOpen', () => {
  it('sends a port number to the port list, naming the services', () => {
    expect(quickActions('443')).toEqual([{ slug: 'reference', params: { port: '443' }, label: 'Port 443: HTTPS, QUIC / HTTP/3' }])
    expect(quickActions('port 12345')[0]).toMatchObject({ params: { port: '12345' }, label: 'Port 12345 in the port list' })
  })

  it('sends a prefix to the subnet calculator', () => {
    expect(quickOpen(' 10.0.0.0/16 ')).toMatchObject({ slug: 'subnet', params: { cidr: '10.0.0.0/16' } })
    expect(quickOpen('2001:db8::/48')?.slug).toBe('subnet')
  })

  it('sends an address to IP lookup', () => {
    expect(quickOpen('168.63.129.16')).toMatchObject({ slug: 'what-is', params: { ip: '168.63.129.16' } })
    expect(quickOpen('fe80::1')?.slug).toBe('what-is')
  })

  it('sends a host name to the DNS trace', () => {
    expect(quickOpen('www.microsoft.com')).toMatchObject({ slug: 'dns', params: { name: 'www.microsoft.com' } })
    expect(quickOpen('_sip._tcp.example.com.')).toMatchObject({ slug: 'dns', params: { name: '_sip._tcp.example.com' } })
  })

  it('sends a range to the Subnet calculator, which turns it into prefixes', () => {
    expect(quickOpen('10.0.0.10-10.0.0.100')).toMatchObject({ slug: 'subnet', params: { cidr: '10.0.0.10-10.0.0.100' } })
    expect(quickOpen('10.0.0.10 - 10.0.0.100')).toMatchObject({ slug: 'subnet', params: { cidr: '10.0.0.10-10.0.0.100' } })
  })

  it('sends a list to IP lists, keeping it out of the URL', () => {
    const q = quickOpen('10.0.0.1, 10.0.0.2\n192.168.0.0/24')
    expect(q).toMatchObject({ slug: 'lists', state: { text: '10.0.0.1, 10.0.0.2\n192.168.0.0/24' } })
    expect(q?.params).toBeUndefined()
  })

  it('ignores anything else', () => {
    for (const s of ['', '   ', 'hello', '10.0.0.0/33', '999.1.1.1']) expect(quickOpen(s)).toBeUndefined()
  })
})

describe('quickActions', () => {
  it('offers the online lookups for an address, marked as online', () => {
    const a = quickActions('8.8.8.8')
    expect(a.map((x) => [x.slug, x.online ?? false])).toEqual([
      ['what-is', false],
      ['what-is', true],
      ['dns', true],
    ])
    expect(quickOpenHref(a[1]!)).toBe('/what-is?ip=8.8.8.8&lookup=1')
  })

  it('offers DNS record types for a host name', () => {
    expect(
      quickActions('example.com')
        .filter((x) => x.slug === 'dns')
        .map((x) => x.params?.type ?? 'A'),
    ).toEqual(['A', 'AAAA', 'MX'])
  })

  it('sends pasted PEM to the certificate decoder without putting it in the URL', () => {
    const pem = ['-----BEGIN CERTIFICATE-----', 'MIIB', '-----END CERTIFICATE-----'].join('\n')
    expect(quickOpen(pem)).toMatchObject({ slug: 'certificates', state: { text: pem } })
    expect(quickOpen(pem)?.params).toBeUndefined()
    expect(quickActions('www.example.com').at(-1)).toMatchObject({
      slug: 'certificates',
      params: { mode: 'site', host: 'www.example.com', run: '1' },
      online: true,
    })
  })

  it('offers "what is my IP" as an online action', () => {
    for (const q of ['my ip', "what's my ip", 'What is my IP?', 'myip', 'whoami'])
      expect(quickOpen(q)).toMatchObject({ slug: 'what-is', params: { me: '1' }, online: true })
    expect(quickOpen('my ipad')?.params?.me).toBeUndefined()
  })
})
