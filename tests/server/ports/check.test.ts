import { createServer, type AddressInfo, type Server } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkPorts, probe, probeAll } from '../../../server/ports/check'

let open: Server
let openPort: number
let closedPort: number

beforeAll(async () => {
  open = createServer((s) => s.end())
  await new Promise<void>((r) => open.listen(0, '127.0.0.1', r))
  openPort = (open.address() as AddressInfo).port
  const tmp = createServer()
  await new Promise<void>((r) => tmp.listen(0, '127.0.0.1', r))
  closedPort = (tmp.address() as AddressInfo).port
  await new Promise((r) => tmp.close(r))
})
afterAll(() => open.close())

describe('port check', () => {
  it('tells open from closed', async () => {
    expect(await probe('127.0.0.1', openPort)).toMatchObject({ port: openPort, state: 'open' })
    expect(await probe('127.0.0.1', closedPort)).toMatchObject({ port: closedPort, state: 'closed', detail: 'Connection refused' })
  })

  it('calls a port with no answer filtered', async () => {
    // 192.0.2.0/24 is a documentation range: nothing answers, so the attempt times out.
    expect(await probe('192.0.2.1', 443, 200)).toMatchObject({ state: expect.stringMatching(/filtered|error/) })
  })

  it('records one call per port', async () => {
    const r = await probeAll({ address: '127.0.0.1', name: 'test.example', calls: [] }, [openPort, closedPort])
    expect(r.ports.map((p) => p.state)).toEqual(['open', 'closed'])
    expect(r.calls).toEqual([
      expect.objectContaining({
        provider: 'ports',
        protocol: 'tcp',
        host: '127.0.0.1',
        hostName: 'test.example',
        sent: `TCP connect to port ${openPort}`,
        detail: 'open',
      }),
      expect.objectContaining({ sent: `TCP connect to port ${closedPort}`, detail: 'closed: Connection refused' }),
    ])
  })

  it('refuses private targets and honours the per-target limit', async () => {
    const deps = { transport: {} as never, cache: {} as never }
    expect(await checkPorts('10.0.0.1', [22], deps)).toMatchObject({ status: 'error', error: expect.stringMatching(/public/) })
    expect(await checkPorts('8.8.8.8', [22], { ...deps, allow: () => false })).toMatchObject({
      status: 'error',
      error: expect.stringMatching(/wait a minute/),
    })
  })
})
