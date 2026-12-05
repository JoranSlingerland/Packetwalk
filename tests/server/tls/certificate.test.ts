import { readFileSync } from 'node:fs'
import { createServer as createTcpServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createServer, type Server } from 'node:tls'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readItems, readPem, type Certificate } from '../../../src/core/cert'
import { handshake } from '../../../server/tls/certificate'

const dir = join(__dirname, '../../corpus/certs')
const read = (f: string) => readFileSync(join(dir, f), 'utf8')

let server: Server
let port: number

beforeAll(async () => {
  server = createServer({ key: read('leaf.key'), cert: read('leaf.pem') + read('intermediate.pem'), ALPNProtocols: ['h2'] }, (s) => s.end())
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as AddressInfo).port
})
afterAll(() => server.close())

describe('live certificate handshake', () => {
  it('reads the chain the server sends, with protocol, ALPN and trust', async () => {
    const r = await handshake({ address: '127.0.0.1', name: 'www.example.test', calls: [] }, port)
    expect(r).toMatchObject({ status: 'ok', host: 'www.example.test', address: '127.0.0.1', protocol: 'TLSv1.3', alpn: 'h2', trusted: false })
    expect(r.trustError).toBeTruthy() // a private test CA isn't in any trust store
    const certs = readItems(readPem(r.chain.join(''))) as Certificate[]
    expect(certs.map((c) => c.subject.attrs.at(-1)?.value)).toEqual(['www.example.test', 'Packetwalk Test Issuing CA 1'])
    expect(r.calls).toEqual([
      expect.objectContaining({
        provider: 'tls',
        protocol: 'tls',
        host: '127.0.0.1',
        hostName: 'www.example.test',
        ok: true,
        sent: `TLS handshake on port ${port}, SNI www.example.test`,
      }),
    ])
  })

  it('reports a closed port', async () => {
    const probe = createTcpServer()
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r))
    const closed = (probe.address() as AddressInfo).port
    await new Promise((r) => probe.close(r))
    const r = await handshake({ address: '127.0.0.1', calls: [] }, closed)
    expect(r).toMatchObject({ status: 'error', error: expect.stringMatching(/refused/), chain: [] })
    expect(r.calls[0]).toMatchObject({ ok: false })
  })

  it('reports a port that speaks something other than TLS', async () => {
    const plain = createTcpServer((s) => s.end('SSH-2.0-OpenSSH_9.9\r\n'))
    await new Promise<void>((r) => plain.listen(0, '127.0.0.1', r))
    const r = await handshake({ address: '127.0.0.1', calls: [] }, (plain.address() as AddressInfo).port)
    plain.close()
    expect(r.status).toBe('error')
  })
})
