import { describe, expect, it } from 'vitest'
import { parseHostPort } from '@/core/net/host-port'

describe('parseHostPort', () => {
  it('reads hosts, ports and URLs', () => {
    expect(parseHostPort('example.com')).toEqual({ host: 'example.com', port: 443 })
    expect(parseHostPort(' example.com:8443 ')).toEqual({ host: 'example.com', port: 8443 })
    expect(parseHostPort('https://user@www.example.com/path?q=1')).toEqual({ host: 'www.example.com', port: 443 })
    expect(parseHostPort('https://www.example.com:4443/')).toEqual({ host: 'www.example.com', port: 4443 })
    expect(parseHostPort('ldaps://dc01.example.com')).toEqual({ host: 'dc01.example.com', port: 636 })
    expect(parseHostPort('[2001:db8::1]:993')).toEqual({ host: '2001:db8::1', port: 993 })
    expect(parseHostPort('2001:db8::1')).toEqual({ host: '2001:db8::1', port: 443 })
    expect(parseHostPort('203.0.113.5:25', 443)).toEqual({ host: '203.0.113.5', port: 25 })
  })
  it('refuses what it cannot read', () => {
    expect(parseHostPort('')).toBeUndefined()
    expect(parseHostPort('example.com:http')).toBeUndefined()
    expect(parseHostPort('example.com:70000')).toBeUndefined()
  })
})
