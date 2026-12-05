export interface PortEntry {
  /** A port, or a range like "137-139". */
  port: string
  protocol: 'TCP' | 'UDP' | 'TCP/UDP'
  service: string
  note?: string
}

/** Well-known and Azure-relevant ports (IANA assignments plus common use). */
export const PORTS: PortEntry[] = [
  { port: '20-21', protocol: 'TCP', service: 'FTP', note: 'data, control' },
  { port: '22', protocol: 'TCP', service: 'SSH, SFTP, SCP' },
  { port: '23', protocol: 'TCP', service: 'Telnet' },
  { port: '25', protocol: 'TCP', service: 'SMTP', note: 'Azure blocks outbound 25 on most subscription types' },
  { port: '49', protocol: 'TCP', service: 'TACACS+' },
  { port: '53', protocol: 'TCP/UDP', service: 'DNS' },
  { port: '67-68', protocol: 'UDP', service: 'DHCP', note: 'server, client' },
  { port: '69', protocol: 'UDP', service: 'TFTP' },
  { port: '80', protocol: 'TCP', service: 'HTTP' },
  { port: '88', protocol: 'TCP/UDP', service: 'Kerberos' },
  { port: '110', protocol: 'TCP', service: 'POP3' },
  { port: '123', protocol: 'UDP', service: 'NTP' },
  { port: '135', protocol: 'TCP', service: 'Microsoft RPC endpoint mapper' },
  { port: '137-139', protocol: 'TCP/UDP', service: 'NetBIOS' },
  { port: '143', protocol: 'TCP', service: 'IMAP' },
  { port: '161-162', protocol: 'UDP', service: 'SNMP', note: 'queries, traps' },
  { port: '179', protocol: 'TCP', service: 'BGP' },
  { port: '389', protocol: 'TCP/UDP', service: 'LDAP' },
  { port: '443', protocol: 'TCP', service: 'HTTPS' },
  { port: '443', protocol: 'UDP', service: 'QUIC / HTTP/3' },
  { port: '445', protocol: 'TCP', service: 'SMB', note: 'Azure Files' },
  { port: '465', protocol: 'TCP', service: 'SMTP over TLS' },
  { port: '500', protocol: 'UDP', service: 'IKE (IPsec)' },
  { port: '514', protocol: 'UDP', service: 'Syslog' },
  { port: '587', protocol: 'TCP', service: 'SMTP submission' },
  { port: '636', protocol: 'TCP', service: 'LDAPS' },
  { port: '853', protocol: 'TCP', service: 'DNS over TLS' },
  { port: '993', protocol: 'TCP', service: 'IMAPS' },
  { port: '995', protocol: 'TCP', service: 'POP3S' },
  { port: '1194', protocol: 'UDP', service: 'OpenVPN' },
  { port: '1433', protocol: 'TCP', service: 'SQL Server, Azure SQL' },
  { port: '1521', protocol: 'TCP', service: 'Oracle' },
  { port: '1812-1813', protocol: 'UDP', service: 'RADIUS', note: 'auth, accounting' },
  { port: '2049', protocol: 'TCP', service: 'NFS' },
  { port: '3268-3269', protocol: 'TCP', service: 'AD Global Catalog', note: 'LDAP, LDAPS' },
  { port: '3306', protocol: 'TCP', service: 'MySQL' },
  { port: '3389', protocol: 'TCP/UDP', service: 'RDP' },
  { port: '3478', protocol: 'UDP', service: 'STUN / TURN' },
  { port: '4500', protocol: 'UDP', service: 'IPsec NAT traversal' },
  { port: '5060-5061', protocol: 'TCP/UDP', service: 'SIP', note: 'plain, TLS' },
  { port: '5432', protocol: 'TCP', service: 'PostgreSQL' },
  { port: '5671-5672', protocol: 'TCP', service: 'AMQP', note: 'TLS, plain; Service Bus, Event Hubs' },
  { port: '5985-5986', protocol: 'TCP', service: 'WinRM', note: 'HTTP, HTTPS' },
  { port: '6379', protocol: 'TCP', service: 'Redis' },
  { port: '6380', protocol: 'TCP', service: 'Azure Cache for Redis (TLS)' },
  { port: '6514', protocol: 'TCP', service: 'Syslog over TLS' },
  { port: '8080', protocol: 'TCP', service: 'HTTP alternate' },
  { port: '8443', protocol: 'TCP', service: 'HTTPS alternate' },
  { port: '9093', protocol: 'TCP', service: 'Kafka (TLS)', note: 'Event Hubs Kafka endpoint' },
  { port: '10250', protocol: 'TCP', service: 'Kubernetes kubelet API' },
  { port: '51820', protocol: 'UDP', service: 'WireGuard' },
]

export interface IpProtocolEntry {
  number: number
  name: string
}

/** IP protocol numbers that show up in firewall rules. */
export const IP_PROTOCOLS: IpProtocolEntry[] = [
  { number: 1, name: 'ICMP' },
  { number: 6, name: 'TCP' },
  { number: 17, name: 'UDP' },
  { number: 41, name: 'IPv6 encapsulation (6in4)' },
  { number: 47, name: 'GRE' },
  { number: 50, name: 'ESP (IPsec)' },
  { number: 51, name: 'AH (IPsec)' },
  { number: 58, name: 'ICMPv6' },
  { number: 89, name: 'OSPF' },
  { number: 112, name: 'VRRP' },
  { number: 132, name: 'SCTP' },
]

const inRange = (range: string, n: number) => {
  const [a, b] = range.split('-').map(Number)
  return n >= a! && n <= (b ?? a!)
}

/**
 * A port number out of "443", "port 443", "443/tcp" or "tcp/443"; undefined
 * for anything else.
 */
export function parsePortQuery(raw: string): number | undefined {
  const m = /^(?:port\s*)?(\d{1,5})(?:\/(?:tcp|udp))?$/i.exec(raw.trim()) ?? /^(?:tcp|udp)\/(\d{1,5})$/i.exec(raw.trim())
  const n = m ? Number(m[1]) : NaN
  return n >= 0 && n <= 65535 ? n : undefined
}

/** Ports for a number, or whose service or note contains the words; port-number matches first. */
export function findPorts(raw: string, limit = 5): PortEntry[] {
  const n = parsePortQuery(raw)
  if (n !== undefined) return PORTS.filter((p) => inRange(p.port, n)).slice(0, limit)
  const q = raw.trim().toLowerCase()
  if (q.length < 2) return []
  const words = q.split(/\s+/)
  return PORTS.filter((p) => {
    const text = `${p.service} ${p.note ?? ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  }).slice(0, limit)
}

/**
 * Ports out of "22, 80 443; 8000-8003". Ranges are expanded; anything that
 * isn't a port in 1–65535 is reported back as-is.
 */
export function parsePortList(raw: string): { ports: number[]; invalid: string[] } {
  const ports = new Set<number>()
  const invalid: string[] = []
  for (const part of raw.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(part)
    const a = m ? Number(m[1]) : NaN
    const b = m?.[2] ? Number(m[2]) : a
    if (!m || a < 1 || b > 65535 || b < a || b - a > 1000) {
      invalid.push(part)
      continue
    }
    for (let p = a; p <= b; p++) ports.add(p)
  }
  return { ports: [...ports].sort((x, y) => x - y), invalid }
}

/** The best-known service on a TCP port, for labelling results. */
export function tcpServiceName(port: number): string | undefined {
  return PORTS.find((p) => p.protocol !== 'UDP' && inRange(p.port, port))?.service
}
