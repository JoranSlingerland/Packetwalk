import { createSocket, type Socket } from 'node:dgram'
import { afterAll, describe, expect, it } from 'vitest'
import { negotiationRequest, probeQuic, readNegotiation } from '../../../server/tls/quic'

const sockets: Socket[] = []
afterAll(() => sockets.forEach((s) => s.close()))

/** A UDP server that answers a long-header packet the way a QUIC server does, or stays silent. */
async function serve(versions: number[] | 'silent', answers = (_version: number) => true): Promise<{ port: number; seen: Buffer[] }> {
  const s = createSocket('udp4')
  sockets.push(s)
  const seen: Buffer[] = []
  s.on('message', (m, from) => {
    seen.push(m)
    if (versions === 'silent' || !answers(m.readUInt32BE(1))) return
    const dl = m[5]!
    const dcid = m.subarray(6, 6 + dl)
    const scid = m.subarray(7 + dl, 7 + dl + m[6 + dl]!)
    const list = Buffer.alloc(versions.length * 4)
    versions.forEach((v, i) => list.writeUInt32BE(v, i * 4))
    s.send(Buffer.concat([Buffer.from([0x80, 0, 0, 0, 0, scid.length]), scid, Buffer.from([dcid.length]), dcid, list]), from.port, from.address)
  })
  await new Promise<void>((r) => s.bind(0, '127.0.0.1', r))
  return { port: s.address().port, seen }
}

const target = { address: '127.0.0.1', name: 'www.example.test', calls: [] }

describe('QUIC check for HTTP/3', () => {
  it('reads the versions a QUIC server lists, leaving out reserved ones', async () => {
    const { port, seen } = await serve([0x0a1a2a3a, 1, 0xff00001d])
    const { result, call } = await probeQuic(target, port)
    expect(result).toMatchObject({ name: 'h3', state: 'accepted', protocol: 'QUIC v1, draft-29' })
    expect(call).toMatchObject({ protocol: 'quic', ok: true, sent: `QUIC version negotiation on UDP port ${port}` })
    expect(seen[0]).toHaveLength(1200)
  })

  it('also asks with a small unknown version, which Akamai answers when it ignores the reserved one', async () => {
    const { port, seen } = await serve([1], (v) => v < 0x10000)
    const { result } = await probeQuic(target, port)
    expect(result).toMatchObject({ state: 'accepted', protocol: 'QUIC v1' })
    expect(seen.map((m) => m.readUInt32BE(1))).toContain(0x0000ffff)
  })

  it('reports silence as no answer', async () => {
    const { port, seen } = await serve('silent')
    const { result, call } = await probeQuic(target, port)
    expect(result).toMatchObject({ state: 'no-answer', detail: expect.stringMatching(/UDP is filtered/) })
    expect(call.ok).toBe(false)
    expect(seen.length).toBe(4)
  }, 10_000)
})

describe('reading a Version Negotiation reply', () => {
  const dcid = Buffer.from('0102030405060708', 'hex')
  const scid = Buffer.from('1112131415161718', 'hex')
  const reply = (d: Buffer, s: Buffer) => Buffer.concat([Buffer.from([0xc5, 0, 0, 0, 0, 8]), d, Buffer.from([8]), s, Buffer.from([0, 0, 0, 1])])

  it('puts the reserved version in the request', () => {
    expect(negotiationRequest(dcid, scid).readUInt32BE(1) & 0x0f0f0f0f).toBe(0x0a0a0a0a)
  })

  it('accepts only a reply that swaps our connection IDs', () => {
    expect(readNegotiation(reply(scid, dcid), dcid, scid)).toEqual([1])
    expect(readNegotiation(reply(dcid, scid), dcid, scid)).toBeUndefined()
    expect(readNegotiation(Buffer.from([0x40, 1, 2]), dcid, scid)).toBeUndefined()
  })
})
