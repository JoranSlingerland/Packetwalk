import { randomBytes } from 'node:crypto'
import { createSocket } from 'node:dgram'
import { isIPv6 } from 'node:net'
import type { CallRecord, TlsProbeResult } from '../../src/core/online/api'
import type { ResolvedTarget } from '../net/target'

const TIMEOUT_MS = 3_000
/** Sent again once, in case the first datagram is lost. */
const RESEND_MS = 1_000
/** QUIC servers ignore Initial datagrams shorter than this (RFC 9000, section 14.1). */
const DATAGRAM_SIZE = 1200
/**
 * Versions no server speaks, so a QUIC server answers with Version
 * Negotiation. Not every one answers every unknown version: 0x1a2a3a4a is of
 * the reserved 0x?a?a?a?a form the RFC says to answer, but Akamai ignores it
 * (and anything from 0x00010000 up) while answering 0x0000ffff. Both go out
 * in each round, and a reply to either counts.
 */
export const UNKNOWN_VERSIONS = [0x1a2a3a4a, 0x0000ffff] as const

const VERSION_NAMES: Record<number, string> = { 0x00000001: 'QUIC v1', 0x6b3343cf: 'QUIC v2', 0xff00001d: 'draft-29' }
const versionName = (v: number) => VERSION_NAMES[v] ?? `0x${v.toString(16).padStart(8, '0')}`

/** A long-header packet with an unknown version and random padding, sized like a client Initial. */
export function negotiationRequest(dcid: Buffer, scid: Buffer, version: number = UNKNOWN_VERSIONS[0]): Buffer {
  const head = Buffer.concat([Buffer.from([0xc0]), Buffer.alloc(4), Buffer.from([dcid.length]), dcid, Buffer.from([scid.length]), scid])
  head.writeUInt32BE(version, 1)
  return Buffer.concat([head, randomBytes(DATAGRAM_SIZE - head.length)])
}

/**
 * The versions in a Version Negotiation reply to our request, or undefined
 * when the datagram is something else. The reply swaps the connection IDs:
 * its destination is our source and its source our destination.
 */
export function readNegotiation(m: Buffer, dcid: Buffer, scid: Buffer): number[] | undefined {
  if (m.length < 7 || (m[0]! & 0x80) === 0 || m.readUInt32BE(1) !== 0) return undefined
  const dl = m[5]!
  if (m.length < 7 + dl || !m.subarray(6, 6 + dl).equals(scid)) return undefined
  const sl = m[6 + dl]!
  const start = 7 + dl + sl
  if (m.length < start || !m.subarray(7 + dl, start).equals(dcid)) return undefined
  const versions: number[] = []
  for (let o = start; o + 4 <= m.length; o += 4) versions.push(m.readUInt32BE(o))
  return versions
}

/**
 * Whether a QUIC server answers on this UDP port, without a QUIC stack: a
 * packet with a version no server speaks makes it reply with the versions it
 * does. That shows QUIC is there (which HTTP/3 needs), not which protocol it
 * would agree, and no handshake or request follows.
 */
export function probeQuic(target: ResolvedTarget, port: number): Promise<{ result: TlsProbeResult; call: CallRecord }> {
  const started = performance.now()
  const dcid = randomBytes(8)
  const scid = randomBytes(8)
  const packets = UNKNOWN_VERSIONS.map((v) => negotiationRequest(dcid, scid, v))
  const socket = createSocket(isIPv6(target.address) ? 'udp6' : 'udp4')
  return new Promise((resolve) => {
    let done = false
    const timers: NodeJS.Timeout[] = []
    const finish = (r: Omit<TlsProbeResult, 'name' | 'ms'>) => {
      if (done) return
      done = true
      timers.forEach(clearTimeout)
      socket.close()
      const ms = Math.round(performance.now() - started)
      resolve({
        result: { name: 'h3', ...r, ms },
        call: {
          provider: 'tls',
          host: target.address,
          hostName: target.name,
          protocol: 'quic',
          sent: `QUIC version negotiation on UDP port ${port}`,
          ok: r.state !== 'error' && r.state !== 'no-answer',
          ms,
          detail: r.state === 'accepted' ? r.protocol : r.detail,
        },
      })
    }
    const send = () => packets.forEach((p) => socket.send(p, (e) => e && finish(udpError(e))))
    socket.on('message', (m) => {
      const versions = readNegotiation(m, dcid, scid)
      if (!versions) return
      const known = versions.filter((v) => (v & 0x0f0f0f0f) !== 0x0a0a0a0a)
      if (known.length === 0) return finish({ state: 'refused', detail: 'A QUIC server answered, but lists no version' })
      finish({ state: 'accepted', protocol: known.map(versionName).join(', ') })
    })
    socket.on('error', (e) => finish(udpError(e)))
    socket.connect(port, target.address, () => {
      send()
      timers.push(setTimeout(send, RESEND_MS))
      timers.push(
        setTimeout(
          () =>
            finish({
              state: 'no-answer',
              detail: `No QUIC answer within ${TIMEOUT_MS / 1000} s: no HTTP/3 here, UDP is filtered, or the server is limiting these answers after many checks`,
            }),
          TIMEOUT_MS,
        ),
      )
    })
  })
}

function udpError(e: NodeJS.ErrnoException): Omit<TlsProbeResult, 'name' | 'ms'> {
  // A connected UDP socket hears about ICMP "port unreachable" as ECONNREFUSED.
  if (e.code === 'ECONNREFUSED') return { state: 'refused', detail: 'Nothing listens on that UDP port' }
  if (e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH') return { state: 'error', detail: 'No route to that address from the lookup server' }
  return { state: 'error', detail: e.message }
}
