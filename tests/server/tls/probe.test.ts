import { readFileSync } from 'node:fs'
import { createServer as createTcpServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createServer, type Server, type TlsOptions } from 'node:tls'
import { afterAll, describe, expect, it } from 'vitest'
import { probeTarget, refusal } from '../../../server/tls/probe'

const dir = join(__dirname, '../../corpus/certs')
const read = (f: string) => readFileSync(join(dir, f), 'utf8')
const servers: Server[] = []

/** A local TLS server with the test certificate and the given limits. */
async function serve(options: TlsOptions): Promise<number> {
  const server = createServer({ key: read('leaf.key'), cert: read('leaf.pem') + read('intermediate.pem'), ...options }, (s) => s.end())
  servers.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return (server.address() as AddressInfo).port
}
afterAll(() => servers.forEach((s) => s.close()))

const target = { address: '127.0.0.1', name: 'www.example.test', calls: [] }
const states = (rows: { name: string; state: string }[]) => Object.fromEntries(rows.map((r) => [r.name, r.state]))

describe('TLS version and ALPN probe', () => {
  it('finds the one version a server accepts, and the protocol it agrees', async () => {
    const port = await serve({ minVersion: 'TLSv1.3', ALPNProtocols: ['h2'] })
    const r = await probeTarget(target, port)
    expect(r.status).toBe('ok')
    expect(states(r.versions)).toEqual({ TLSv1: 'refused', 'TLSv1.1': 'refused', 'TLSv1.2': 'refused', 'TLSv1.3': 'accepted' })
    expect(r.versions.find((v) => v.name === 'TLSv1.3')).toMatchObject({ protocol: 'TLSv1.3', cipher: expect.stringMatching(/^TLS_/) })
    expect(states(r.alpn)).toEqual({ h2: 'accepted', 'http/1.1': 'refused' })
    expect(r.calls).toHaveLength(6)
    expect(r.calls.map((c) => c.sent)).toContain(`TLS handshake on port ${port}, TLSv1.2 only`)
  })

  it('sees a server without ALPN as offering neither protocol', async () => {
    const port = await serve({ minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' })
    const r = await probeTarget(target, port)
    expect(states(r.versions)).toEqual({ TLSv1: 'refused', 'TLSv1.1': 'refused', 'TLSv1.2': 'accepted', 'TLSv1.3': 'refused' })
    expect(r.alpn.map((a) => [a.name, a.state, a.detail])).toEqual([
      ['h2', 'refused', 'The handshake worked, but the server agreed no application protocol'],
      ['http/1.1', 'refused', 'The handshake worked, but the server agreed no application protocol'],
    ])
  })

  it('reports a closed port once instead of six times', async () => {
    const probe = createTcpServer()
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r))
    const closed = (probe.address() as AddressInfo).port
    await new Promise((r) => probe.close(r))
    const r = await probeTarget(target, closed)
    expect(r).toMatchObject({ status: 'error', error: expect.stringMatching(/refused/), versions: [], alpn: [] })
    expect(r.calls).toHaveLength(6)
  })
})

describe('reading a failed handshake', () => {
  it('tells the server turning a version down from other failures', () => {
    expect(refusal('ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION', '').state).toBe('refused')
    expect(refusal('ERR_SSL_UNSUPPORTED_PROTOCOL', '').state).toBe('refused')
    expect(refusal('ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE', '').state).toBe('refused')
    expect(refusal('ECONNRESET', '').state).toBe('refused')
    expect(refusal('ECONNREFUSED', '')).toEqual({ state: 'error', detail: 'Connection refused: nothing listens on that port' })
    expect(refusal('EPROTO', 'something odd')).toEqual({ state: 'error', detail: 'something odd' })
  })
})
