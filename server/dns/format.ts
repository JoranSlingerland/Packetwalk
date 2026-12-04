import type * as packet from 'dns-packet'
import type { DnsRecord } from '../../src/core/online/api'

const hex = (b: Buffer | Uint8Array) => Buffer.from(b).toString('hex')

/** Record data as one line of zone-file-like text. */
export function formatData(a: packet.Answer): string {
  const d = (a as { data?: unknown }).data
  switch (a.type) {
    case 'A':
    case 'AAAA':
    case 'CNAME':
    case 'DNAME':
    case 'NS':
    case 'PTR':
      return String(d)
    case 'MX': {
      const m = d as packet.MxData
      return `${m.preference} ${m.exchange}`
    }
    case 'TXT': {
      const parts = Array.isArray(d) ? d : [d]
      return parts.map((p) => JSON.stringify(Buffer.isBuffer(p) ? p.toString('utf8') : String(p))).join(' ')
    }
    case 'SOA': {
      const s = d as packet.SoaData
      return `${s.mname} ${s.rname} ${s.serial} ${s.refresh} ${s.retry} ${s.expire} ${s.minimum}`
    }
    case 'SRV': {
      const s = d as packet.SrvData
      return `${s.priority} ${s.weight} ${s.port} ${s.target}`
    }
    case 'CAA': {
      const c = d as packet.CaaData
      return `${c.flags ?? 0} ${c.tag} ${JSON.stringify(c.value)}`
    }
    case 'DS': {
      const s = d as packet.DsData
      return `${s.keyTag} ${s.algorithm} ${s.digestType} ${hex(s.digest)}`
    }
    case 'DNSKEY': {
      const k = d as packet.DnskeyData
      return `${k.flags} 3 ${k.algorithm} ${Buffer.from(k.key).toString('base64')}`
    }
    case 'TLSA': {
      const t = d as packet.TlsaData
      return `${t.usage} ${t.selector} ${t.matchingType} ${hex(t.certificate)}`
    }
    case 'RRSIG': {
      const r = d as packet.RrsigData
      return `${r.typeCovered} ${r.algorithm} ${r.labels} ${r.originalTTL} … ${r.keyTag} ${r.signersName}`
    }
    default:
      if (Buffer.isBuffer(d)) return hex(d)
      if (typeof d === 'string') return d
      if (typeof d === 'number' || typeof d === 'boolean') return String(d)
      return JSON.stringify(d) ?? ''
  }
}

export const displayName = (name: string) => (name === '' || name === '.' ? '.' : `${name.replace(/\.$/, '')}.`)

export function toRecord(a: packet.Answer): DnsRecord {
  return { name: displayName(a.name), type: a.type, ttl: (a as { ttl?: number }).ttl ?? 0, data: formatData(a) }
}
