import dgram from 'node:dgram'
import net from 'node:net'
import { randomInt } from 'node:crypto'
import * as packet from 'dns-packet'

export interface DnsQuestion {
  name: string
  type: string
}

export interface DnsReply {
  packet: packet.DecodedPacket
  rcode: string
  protocol: 'udp' | 'tcp'
  ms: number
}

/** Sends one non-recursive question to one server. Swappable for tests. */
export interface DnsTransport {
  query(serverIp: string, question: DnsQuestion): Promise<DnsReply>
}

export class DnsTimeoutError extends Error {}

const UDP_PAYLOAD = 1232 // the DNS Flag Day 2020 EDNS buffer size

function encodeQuery(id: number, q: DnsQuestion): packet.Packet {
  return {
    type: 'query',
    id,
    flags: 0, // RD off: we walk the tree ourselves
    questions: [{ name: q.name, type: q.type as packet.RecordType, class: 'IN' }],
    additionals: [{ type: 'OPT', name: '.', udpPayloadSize: UDP_PAYLOAD, extendedRcode: 0, ednsVersion: 0, flags: 0, flag_do: false, options: [] }],
  }
}

function rcodeOf(p: packet.DecodedPacket): string {
  return (p as packet.DecodedPacket & { rcode?: string }).rcode ?? 'NOERROR'
}

function matches(p: packet.DecodedPacket, id: number, q: DnsQuestion): boolean {
  const pq = p.questions?.[0]
  return p.id === id && p.type === 'response' && !!pq && pq.name.toLowerCase() === q.name.toLowerCase() && pq.type === q.type
}

/** UDP first, TCP when the reply comes back truncated. */
export class NetworkTransport implements DnsTransport {
  timeoutMs: number
  constructor(timeoutMs = 2000) {
    this.timeoutMs = timeoutMs
  }

  async query(serverIp: string, question: DnsQuestion): Promise<DnsReply> {
    const started = performance.now()
    const udp = await this.udp(serverIp, question)
    if (!udp.flag_tc) return { packet: udp, rcode: rcodeOf(udp), protocol: 'udp', ms: Math.round(performance.now() - started) }
    const tcp = await this.tcp(serverIp, question)
    return { packet: tcp, rcode: rcodeOf(tcp), protocol: 'tcp', ms: Math.round(performance.now() - started) }
  }

  private udp(serverIp: string, q: DnsQuestion): Promise<packet.DecodedPacket> {
    const id = randomInt(0, 65536)
    const socket = dgram.createSocket(net.isIPv6(serverIp) ? 'udp6' : 'udp4')
    return new Promise((resolve, reject) => {
      const done = (fn: () => void) => {
        clearTimeout(timer)
        socket.close()
        fn()
      }
      const timer = setTimeout(() => done(() => reject(new DnsTimeoutError(`No reply in ${this.timeoutMs / 1000} s`))), this.timeoutMs)
      socket.on('error', (e) => done(() => reject(e)))
      socket.on('message', (msg, rinfo) => {
        if (rinfo.address !== serverIp) return // only the server we asked
        let p: packet.DecodedPacket
        try {
          p = packet.decode(msg)
        } catch {
          return
        }
        if (matches(p, id, q)) done(() => resolve(p))
      })
      socket.send(packet.encode(encodeQuery(id, q)), 53, serverIp)
    })
  }

  private tcp(serverIp: string, q: DnsQuestion): Promise<packet.DecodedPacket> {
    const id = randomInt(0, 65536)
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host: serverIp, port: 53 })
      let buf = Buffer.alloc(0)
      const done = (fn: () => void) => {
        clearTimeout(timer)
        socket.destroy()
        fn()
      }
      const timer = setTimeout(() => done(() => reject(new DnsTimeoutError(`No reply over TCP in ${this.timeoutMs / 1000} s`))), this.timeoutMs)
      socket.on('error', (e) => done(() => reject(e)))
      socket.on('connect', () => socket.write(packet.streamEncode(encodeQuery(id, q))))
      socket.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk])
        if (buf.length > 65537) return done(() => reject(new Error('Reply too large')))
        if (buf.length < 2 || buf.length < 2 + buf.readUInt16BE(0)) return
        try {
          const p = packet.decode(buf.subarray(2, 2 + buf.readUInt16BE(0)))
          done(() => (matches(p, id, q) ? resolve(p) : reject(new Error('Reply did not match the question'))))
        } catch (e) {
          done(() => reject(e as Error))
        }
      })
    })
  }
}
