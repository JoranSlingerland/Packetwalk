/**
 * Tunnel overhead and TCP MSS. Overheads are per-packet bytes added outside
 * the inner IP packet. Where an overhead depends on cipher and padding the
 * worst case is used, and the note says so.
 */

export interface Encapsulation {
  id: string
  name: string
  bytes: number
  note: string
}

export const ENCAPSULATIONS: Encapsulation[] = [
  { id: 'pppoe', name: 'PPPoE', bytes: 8, note: 'PPPoE 6 + PPP 2' },
  { id: 'gre', name: 'GRE over IPv4', bytes: 24, note: 'outer IPv4 20 + GRE 4' },
  { id: 'gre-key', name: 'GRE with key over IPv4', bytes: 28, note: 'outer IPv4 20 + GRE 4 + key 4' },
  { id: 'ipip', name: 'IP-in-IP (IPv4)', bytes: 20, note: 'outer IPv4 20' },
  { id: 'vxlan', name: 'VXLAN over IPv4', bytes: 50, note: 'outer IPv4 20 + UDP 8 + VXLAN 8 + inner Ethernet 14' },
  { id: 'wireguard4', name: 'WireGuard over IPv4', bytes: 60, note: 'outer IPv4 20 + UDP 8 + WireGuard 32' },
  { id: 'wireguard6', name: 'WireGuard over IPv6', bytes: 80, note: 'outer IPv6 40 + UDP 8 + WireGuard 32' },
  {
    id: 'esp-gcm',
    name: 'IPsec ESP tunnel, AES-GCM (IPv4)',
    bytes: 57,
    note: 'outer IPv4 20 + ESP 8 + IV 8 + ICV 16 + pad and trailer up to 5 (worst case)',
  },
  {
    id: 'esp-cbc-sha256',
    name: 'IPsec ESP tunnel, AES-CBC + SHA-256 (IPv4)',
    bytes: 77,
    note: 'outer IPv4 20 + ESP 8 + IV 16 + ICV 16 + pad and trailer up to 17 (worst case)',
  },
  { id: 'nat-t', name: 'NAT traversal (UDP 4500)', bytes: 8, note: 'UDP 8, added to IPsec behind NAT' },
  { id: 'mpls', name: 'MPLS label', bytes: 4, note: 'per label' },
]

export interface MtuResult {
  /** Bytes left for the inner IP packet. */
  innerMtu: number
  overhead: number
  /** TCP MSS without options: inner MTU minus inner IP and TCP headers. */
  mss: number
  /** MSS with TCP timestamps, the common case on Linux. */
  mssWithTimestamps: number
}

export function computeMtu(linkMtu: number, layers: readonly { bytes: number; count?: number }[], innerVersion: 4 | 6): MtuResult {
  const overhead = layers.reduce((sum, l) => sum + l.bytes * (l.count ?? 1), 0)
  const innerMtu = linkMtu - overhead
  const headers = (innerVersion === 4 ? 20 : 40) + 20
  const mss = innerMtu - headers
  return { innerMtu, overhead, mss, mssWithTimestamps: mss - 12 }
}
