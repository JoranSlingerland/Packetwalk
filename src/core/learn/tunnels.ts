import type { Walkthrough } from './types'

export const GRE: Walkthrough = {
  id: 'gre',
  name: 'GRE',
  full: 'Generic Routing Encapsulation',
  number: 47,
  layer: 3,
  summary: 'A plain tunnel: any packet, wrapped in a small header and a new IP header, with no encryption.',
  actors: ['Host A', 'Router A', 'Router B', 'Host B'],
  reference: 'RFC 2784, RFC 2890',
  azure:
    'GRE packets are blocked in Azure virtual networks, so a GRE tunnel can’t run through one (to an NVA, say). Connect sites to Azure with IPsec (VPN Gateway) or ExpressRoute.',
  steps: [
    {
      title: 'Wrapping a packet',
      text: [
        'Router A takes a packet headed for the other site and puts a 4-byte GRE header and a new IP header (Protocol 47) in front of it, addressed to Router B. The GRE header’s Protocol type says what is inside, using Ethernet’s numbers: 0x0800 for IPv4.',
      ],
      messages: [
        { from: 0, to: 1, label: 'IPv4 10.1.0.4 → 10.2.0.5' },
        { from: 1, to: 2, label: 'IPv4 proto 47 [GRE [inner packet]]' },
      ],
      header: { id: 'gre', highlight: ['ptype', 'ver'], values: { ptype: '0x0800', ver: '0' } },
    },
    {
      title: 'Unwrapping',
      text: [
        'Router B strips the outer IP and GRE headers and routes the inner packet as if it came in on a normal interface, the tunnel interface. Both sides see the tunnel as one point-to-point link, whatever lies between.',
      ],
      messages: [{ from: 2, to: 3, label: 'IPv4 10.1.0.4 → 10.2.0.5' }],
    },
    {
      title: 'Optional fields',
      text: [
        'Three flags add fields: a checksum, a key that tells several tunnels between the same two routers apart (NVGRE puts a virtual subnet ID here) and a sequence number so the far end can spot reordering. Most tunnels use none of them.',
      ],
      header: { id: 'gre', highlight: ['c', 'k', 's', 'checksum', 'key', 'seqno'], values: { k: '1', key: '1001' } },
    },
    {
      title: 'Why use it',
      text: [
        'GRE carries what plain IPsec tunnels historically couldn’t: multicast and routing protocols such as OSPF, and protocols other than IP. It encrypts nothing, so over the internet it usually runs inside IPsec (GRE over IPsec).',
        'It costs 24 bytes on IPv4 (20 outer IP + 4 GRE), so the tunnel MTU is 1,476 on a 1,500-byte path. GRE has no ports, so it doesn’t pass most NAT.',
      ],
    },
  ],
}

export const ESP: Walkthrough = {
  id: 'esp',
  name: 'ESP',
  full: 'Encapsulating Security Payload (IPsec)',
  number: 50,
  layer: 3,
  summary: 'IPsec’s workhorse: encrypts and authenticates each packet between two peers that agreed on keys with IKE.',
  actors: ['Host A', 'VPN gateway A', 'VPN gateway B', 'Host B'],
  reference: 'RFC 4303, RFC 7296 (IKEv2), RFC 3948 (NAT traversal)',
  azure:
    'Azure VPN Gateway builds site-to-site tunnels with IKE and ESP. ESP is allowed in virtual networks, so an NVA can terminate IPsec too, and NSG rules can match ESP, though only through ARM templates, not the portal. Microsoft recommends MSS clamping at 1,350 bytes or a tunnel MTU of 1,400.',
  steps: [
    {
      title: 'First, IKE',
      text: [
        'Before any ESP packet, the gateways run IKE over UDP 500: they agree on algorithms, prove who they are (pre-shared key or certificates) and derive keys. The result is a pair of security associations (SAs), one per direction, each named by an SPI.',
        'Which traffic goes into the tunnel is set by traffic selectors (policy-based) or by routes to a tunnel interface (route-based).',
      ],
      messages: [
        { from: 1, to: 2, label: 'IKE_SA_INIT (UDP 500)' },
        { from: 2, to: 1, label: 'IKE_SA_INIT response' },
        { from: 1, to: 2, label: 'IKE_AUTH' },
        { from: 2, to: 1, label: 'IKE_AUTH response: SAs up' },
      ],
    },
    {
      title: 'Tunnel mode',
      text: [
        'Gateway A takes the whole packet from Host A, encrypts it, and sends it inside a new IP header with Protocol 50, addressed to gateway B. Anyone in between sees only the two gateways’ addresses, the SPI and a sequence number.',
      ],
      messages: [
        { from: 0, to: 1, label: 'IPv4 10.1.0.4 → 10.2.0.5' },
        { from: 1, to: 2, label: 'IPv4 proto 50 [ESP, encrypted]' },
        { from: 2, to: 3, label: 'IPv4 10.1.0.4 → 10.2.0.5' },
      ],
      header: { id: 'esp', highlight: ['spi', 'seq'], values: { spi: '0x8f3a21c4', seq: '1' } },
    },
    {
      title: 'Inside the packet',
      text: [
        'After the SPI and sequence number comes the encrypted part: the inner packet, padding, the pad length and Next header (4: an IPv4 packet). At the end, the integrity check value lets gateway B confirm the packet is from A and unchanged before decrypting it.',
        'The sequence number guards against replay: B drops any number it has already seen.',
      ],
      header: { id: 'esp', highlight: ['seq'] },
    },
    {
      title: 'NAT traversal',
      text: [
        'ESP has no ports, so a NAT device can’t tell ESP flows apart. IKE checks whether there is NAT on the path; if so, both sides move to UDP 4500 and wrap every ESP packet in UDP, which NAT handles like any other UDP flow.',
      ],
      messages: [{ from: 1, to: 2, label: 'UDP 4500 [ESP]' }],
    },
    {
      title: 'The cost in bytes',
      text: [
        'Tunnel mode adds a new IP header, ESP header, padding, trailer and integrity check: 50 to 80 bytes depending on algorithms, more with NAT traversal. Packets that were 1,500 bytes no longer fit, so clamp TCP MSS on the tunnel (the Quick reference has an MTU calculator for this).',
      ],
    },
  ],
}

export const AH: Walkthrough = {
  id: 'ah',
  name: 'AH',
  full: 'Authentication Header (IPsec)',
  number: 51,
  layer: 3,
  summary: 'IPsec without encryption: proves who sent a packet and that it wasn’t changed, including most of its IP header.',
  actors: ['Peer A', 'NAT', 'Peer B'],
  reference: 'RFC 4302',
  azure: 'AH is allowed in Azure virtual networks, and NSG rules can match it through ARM templates. Azure VPN Gateway uses ESP, not AH.',
  steps: [
    {
      title: 'Authenticity, not secrecy',
      text: [
        'AH sits between the IP header and the payload. It carries an integrity check value computed with a key the peers share, so the receiver knows the packet came from its peer and wasn’t changed. Anyone can still read it.',
      ],
      messages: [{ from: 0, to: 2, label: 'IPv4 proto 51 [AH [TCP …]]' }],
      header: { id: 'ah', highlight: ['next', 'spi', 'seq'], values: { next: '6', spi: '0x51c0ffee', seq: '1' } },
    },
    {
      title: 'It covers the IP header too',
      text: [
        'Unlike ESP, AH’s check also covers the outer IP header, except the fields routers change on the way (TTL, checksum, DSCP). Addresses are covered.',
      ],
      header: { id: 'ah', highlight: ['plen'] },
    },
    {
      title: 'Which breaks NAT',
      text: [
        'A NAT device rewrites the source address, the check fails and the receiver drops the packet. There is no NAT traversal for AH, unlike ESP.',
        'Since ESP can authenticate without encrypting (null encryption) and does survive NAT, AH is rarely used today.',
      ],
      messages: [
        { from: 0, to: 1, label: 'AH, src 10.0.0.4' },
        { from: 1, to: 2, label: 'AH, src rewritten to 203.0.113.7', lost: true },
      ],
    },
  ],
}
