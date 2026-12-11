/** The OSI model's seven layers, how TCP/IP maps onto them, and how a request is wrapped on its way down. */

export interface OsiLayer {
  number: number
  name: string
  /** What the layer does, in a sentence. */
  role: string
  /** What one unit of data is called here. */
  pdu: string
  /** What a device or service working at this layer decides on. */
  sees: string
  examples: string[]
  /** Azure services and features that work at this layer. */
  azure: string[]
  /** Its layer in the four-layer TCP/IP model. */
  tcpip: 'Application' | 'Transport' | 'Internet' | 'Link'
}

export const OSI_LAYERS: OsiLayer[] = [
  {
    number: 7,
    name: 'Application',
    role: 'The protocol the program speaks: what is asked for and what comes back.',
    pdu: 'Data',
    sees: 'Host names, URLs, paths, headers, cookies',
    examples: ['HTTP', 'DNS', 'SMTP', 'SSH', 'LDAP', 'RDP'],
    azure: ['Application Gateway and its WAF', 'Front Door', 'Azure Firewall application rules and FQDN filtering', 'Azure DNS'],
    tcpip: 'Application',
  },
  {
    number: 6,
    name: 'Presentation',
    role: 'How data is represented: encoding, compression, encryption.',
    pdu: 'Data',
    sees: 'Character sets, formats, encryption',
    examples: ['TLS (often placed here or at 5)', 'JSON, XML', 'ASN.1', 'gzip'],
    azure: ['TLS termination on Application Gateway and Front Door'],
    tcpip: 'Application',
  },
  {
    number: 5,
    name: 'Session',
    role: 'Opening, keeping and closing a dialogue between two programs.',
    pdu: 'Data',
    sees: 'Sessions, checkpoints',
    examples: ['TLS sessions', 'RPC', 'NetBIOS', 'SMB sessions'],
    azure: ['Nothing separate: TLS and the application protocol do this work'],
    tcpip: 'Application',
  },
  {
    number: 4,
    name: 'Transport',
    role: 'Getting data from one program to another: ports, and for TCP, reliability and order.',
    pdu: 'Segment (TCP), datagram (UDP)',
    sees: 'Protocol and ports: the 5-tuple',
    examples: ['TCP', 'UDP', 'QUIC (over UDP)', 'SCTP'],
    azure: ['Load Balancer', 'NSG rules (ports)', 'Azure Firewall network rules', 'NAT Gateway (SNAT ports)'],
    tcpip: 'Transport',
  },
  {
    number: 3,
    name: 'Network',
    role: 'Getting a packet from one address to another across networks: addressing and routing.',
    pdu: 'Packet',
    sees: 'Source and destination IP addresses',
    examples: ['IPv4', 'IPv6', 'ICMP', 'IPsec (ESP, AH)', 'OSPF'],
    azure: ['Virtual networks and subnets', 'Route tables (UDRs)', 'VNet peering', 'VPN Gateway', 'NSG rules (addresses)'],
    tcpip: 'Internet',
  },
  {
    number: 2,
    name: 'Data link',
    role: 'Getting a frame to the next device on the same link: MAC addresses, VLANs, error detection.',
    pdu: 'Frame',
    sees: 'MAC addresses, VLAN tags',
    examples: ['Ethernet', 'Wi-Fi (802.11)', 'ARP', 'VLAN (802.1Q)', 'PPP'],
    azure: ['None you can configure: a virtual network has no layer 2', 'ExpressRoute’s provider handoff (802.1Q tags)'],
    tcpip: 'Link',
  },
  {
    number: 1,
    name: 'Physical',
    role: 'Turning bits into signals on a wire, fibre or radio, and back.',
    pdu: 'Bits',
    sees: 'Voltage, light, radio; cables and connectors',
    examples: ['Copper and fibre Ethernet', 'Wi-Fi radio', 'DSL', 'SFP optics'],
    azure: ['ExpressRoute Direct (your own ports on Microsoft’s routers)'],
    tcpip: 'Link',
  },
]

/** One stage of wrapping a request on its way down the stack, or unwrapping it on the way up. */
export interface EncapStep {
  layer: number
  title: string
  text: string
  /** The headers around the data at this stage, outermost first. */
  parts: { label: string; layer: number; bytes?: number }[]
}

export const ENCAPSULATION: EncapStep[] = [
  {
    layer: 7,
    title: 'Application: the request',
    text: 'The browser writes an HTTP request. To the program this is all there is: it asks the operating system to send these bytes to 203.0.113.10, port 443.',
    parts: [{ label: 'GET / HTTP/1.1', layer: 7 }],
  },
  {
    layer: 6,
    title: 'Presentation and session: TLS',
    text: 'TLS encrypts the request into records (5-byte header in front, an authentication tag behind) inside the session the TLS handshake set up. From here down nothing can read the request.',
    parts: [
      { label: 'TLS', layer: 6, bytes: 5 },
      { label: 'encrypted request', layer: 7 },
    ],
  },
  {
    layer: 4,
    title: 'Transport: a TCP segment',
    text: 'TCP cuts the stream into segments that fit the path and puts a 20-byte header in front: ports, sequence and acknowledgment numbers. Now it can be delivered to the right program and put back in order.',
    parts: [
      { label: 'TCP', layer: 4, bytes: 20 },
      { label: 'TLS', layer: 6, bytes: 5 },
      { label: 'encrypted request', layer: 7 },
    ],
  },
  {
    layer: 3,
    title: 'Network: an IP packet',
    text: 'IP adds a 20-byte header with the source and destination addresses and Protocol 6 (TCP). This is what routers read, hop by hop, all the way to the server.',
    parts: [
      { label: 'IP', layer: 3, bytes: 20 },
      { label: 'TCP', layer: 4, bytes: 20 },
      { label: 'TLS', layer: 6, bytes: 5 },
      { label: 'encrypted request', layer: 7 },
    ],
  },
  {
    layer: 2,
    title: 'Data link: an Ethernet frame',
    text: 'Ethernet adds a 14-byte header with MAC addresses, of this host and of the next hop only (the gateway, found with ARP), and a 4-byte checksum (FCS) at the end. The frame is rebuilt at every router; the IP packet inside travels on.',
    parts: [
      { label: 'Ethernet', layer: 2, bytes: 14 },
      { label: 'IP', layer: 3, bytes: 20 },
      { label: 'TCP', layer: 4, bytes: 20 },
      { label: 'TLS', layer: 6, bytes: 5 },
      { label: 'encrypted request', layer: 7 },
      { label: 'FCS', layer: 2, bytes: 4 },
    ],
  },
  {
    layer: 1,
    title: 'Physical: bits on the wire',
    text: 'The network card sends a preamble so the receiver can lock on, then the frame bit by bit as electrical, light or radio signals. The 1,500-byte MTU counts from the IP header to the end of the data: Ethernet’s own header and FCS come on top.',
    parts: [
      { label: 'Preamble', layer: 1, bytes: 8 },
      { label: 'Ethernet', layer: 2, bytes: 14 },
      { label: 'IP', layer: 3, bytes: 20 },
      { label: 'TCP', layer: 4, bytes: 20 },
      { label: 'TLS', layer: 6, bytes: 5 },
      { label: 'encrypted request', layer: 7 },
      { label: 'FCS', layer: 2, bytes: 4 },
    ],
  },
  {
    layer: 7,
    title: 'Up the stack at the server',
    text: 'The server does it all in reverse: the card checks the FCS and strips the frame, IP checks the address and hands the payload to TCP (Protocol 6), TCP puts segments in order and hands the stream to the program on port 443, TLS decrypts, and the web server reads GET /. Each layer reads only its own header.',
    parts: [{ label: 'GET / HTTP/1.1', layer: 7 }],
  },
]
