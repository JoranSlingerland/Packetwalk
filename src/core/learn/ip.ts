import type { Walkthrough } from './types'

export const IPV4: Walkthrough = {
  id: 'ipv4',
  name: 'IPv4',
  full: 'Internet Protocol version 4',
  layer: 3,
  summary: 'Gets a packet from one address to another, one router at a time, with no promise it arrives.',
  actors: ['Host A', 'Router', 'Host B'],
  reference: 'RFC 791, RFC 826 (ARP), RFC 1191 (path MTU)',
  azure:
    'A virtual network is a layer 3 overlay with no layer 2 behind it: VMs still send ARP, but the platform answers and delivers by IP address. The default gateway (the subnet’s first usable address) doesn’t answer ping. Azure drops fragments that arrive out of order and handles fragments outside Accelerated Networking, so avoid fragmenting: over VPN, clamp TCP MSS to 1,350 or set the tunnel MTU to 1,400.',
  steps: [
    {
      title: 'Building the packet',
      text: [
        'Host A (10.0.0.4) wants to send something to Host B (10.1.0.5). Whatever it sends, a TCP segment for example, goes inside an IPv4 packet: a 20-byte header in front of the data.',
        'The header says who it is from, where it goes, what is inside (Protocol 6 means TCP) and how many routers it may cross (TTL). IP doesn’t open a connection or wait for an answer: every packet is sent on its own.',
      ],
      header: {
        id: 'ipv4',
        highlight: ['version', 'ihl', 'ttl', 'protocol', 'src', 'dst'],
        values: { version: '4', ihl: '5', ttl: '64', protocol: '6', src: '10.0.0.4', dst: '10.1.0.5' },
      },
    },
    {
      title: 'Local, or via the gateway?',
      text: [
        'A compares B’s address with its own subnet (10.0.0.0/24). 10.1.0.5 is outside it, so the packet goes to the default gateway, 10.0.0.1. The IP header still names B as the destination: the gateway only shows up in the Ethernet frame around it.',
        'To build that frame, A needs the gateway’s MAC address. It asks the whole segment with ARP (“who has 10.0.0.1?”) and the gateway answers. A caches the answer for a while.',
      ],
      messages: [
        { from: 0, to: 1, label: 'ARP: who has 10.0.0.1?' },
        { from: 1, to: 0, label: 'ARP: 10.0.0.1 is at 00:15:5d:…' },
      ],
    },
    {
      title: 'Each router hop',
      text: [
        'The router looks up the destination address in its routing table and picks the most specific matching route (longest prefix match), here a directly connected 10.1.0.0/24.',
        'Before sending it on, it takes one off the TTL and recomputes the header checksum, because the header changed. Addresses stay as they are, unless the router also does NAT.',
      ],
      messages: [
        { from: 0, to: 1, label: 'IPv4 to 10.1.0.5, TTL 64' },
        { from: 1, to: 2, label: 'IPv4 to 10.1.0.5, TTL 63' },
      ],
      header: { id: 'ipv4', highlight: ['ttl', 'checksum', 'dst'], values: { ttl: '63', dst: '10.1.0.5' } },
    },
    {
      title: 'When TTL runs out',
      text: [
        'If routes form a loop, the packet would circle forever. TTL stops that: the router that takes it to 0 drops the packet and sends ICMP “time exceeded” back to the source.',
        'Traceroute uses exactly this: it sends packets with TTL 1, 2, 3… and lists the routers that answer.',
      ],
      header: { id: 'ipv4', highlight: ['ttl'], values: { ttl: '1 → 0' } },
    },
    {
      title: 'Too big for the next link',
      text: [
        'Each link has an MTU, the largest packet it carries (1,500 bytes on most Ethernet). A packet longer than that is split into fragments. Each fragment gets its own IP header with the same Identification, MF set on all but the last, and an offset saying where its piece belongs.',
        'Only the destination puts the pieces back together. If one is lost, all are lost. With DF set (most TCP traffic), the router drops the packet instead and sends ICMP “fragmentation needed” with its MTU, so the sender can send smaller packets: path MTU discovery. A firewall that drops that ICMP message makes big packets disappear while small ones still work.',
      ],
      messages: [
        { from: 0, to: 1, label: '1,600 bytes, DF set' },
        { from: 1, to: 0, label: 'ICMP 3/4: fragmentation needed, MTU 1,500' },
      ],
      header: { id: 'ipv4', highlight: ['length', 'id', 'df', 'mf', 'offset'], values: { length: '1600', id: '0x1c46', df: '1', mf: '0', offset: '0' } },
    },
    {
      title: 'Delivery',
      text: [
        'B sees its own address as the destination, checks the header checksum and hands the payload to whatever the Protocol field names: 6, so TCP gets it.',
        'If something was lost on the way, IP doesn’t notice. Putting things right is the job of the layer above, such as TCP.',
      ],
      header: { id: 'ipv4', highlight: ['dst', 'protocol', 'checksum'], values: { dst: '10.1.0.5', protocol: '6' } },
    },
  ],
}

export const IPV6: Walkthrough = {
  id: 'ipv6',
  name: 'IPv6',
  full: 'Internet Protocol version 6',
  layer: 3,
  summary: 'IP with 128-bit addresses and a simpler fixed header; neighbours are found with ICMPv6 instead of ARP.',
  actors: ['Host A', 'Router', 'Host B'],
  reference: 'RFC 8200, RFC 4861 (neighbor discovery), RFC 8201 (path MTU)',
  azure:
    'IPv6 subnets in Azure are always exactly /64. A dual-stack virtual network carries IPv4 and IPv6 side by side, and like IPv4 it has no layer 2 behind it: the platform answers neighbor discovery and delivers by address.',
  steps: [
    {
      title: 'A simpler header',
      text: [
        'The IPv6 header is always 40 bytes. Compared with IPv4 it dropped the header checksum (the link and TCP or UDP already check), the fragmentation fields and the options.',
        'Anything optional moves into extension headers, chained by Next header: each says what comes after it, until the payload.',
      ],
      header: {
        id: 'ipv6',
        highlight: ['version', 'next', 'hop', 'src', 'dst'],
        values: { version: '6', next: '6', hop: '64', src: '2001:db8:1::4', dst: '2001:db8:2::5' },
      },
    },
    {
      title: 'Finding the router',
      text: [
        'Routers announce themselves with Router Advertisements (ICMPv6 type 134), sent to all nodes and on request. From them a host learns its default gateway (the router’s link-local fe80:: address), the prefix of the link and whether to build its own address (SLAAC) or ask DHCPv6.',
      ],
      messages: [
        { from: 0, to: 1, label: 'Router Solicitation to ff02::2' },
        { from: 1, to: 0, label: 'Router Advertisement: prefix 2001:db8:1::/64' },
      ],
    },
    {
      title: 'Neighbor discovery instead of ARP',
      text: [
        'To find the router’s MAC address, A sends a Neighbor Solicitation (type 135). Not to everyone, as ARP does, but to a solicited-node multicast address built from the last 24 bits of the target address, so only a few hosts even look at it.',
        'The router answers with a Neighbor Advertisement (136) holding its MAC. IPv6 has no broadcast at all.',
      ],
      messages: [
        { from: 0, to: 1, label: 'Neighbor Solicitation for fe80::1' },
        { from: 1, to: 0, label: 'Neighbor Advertisement: at 00:15:5d:…' },
      ],
      header: { id: 'icmpv6-ns', highlight: ['type', 'target'], values: { type: '135', target: 'fe80::1' } },
    },
    {
      title: 'Forwarding',
      text: [
        'Each router takes one off the hop limit and forwards by longest prefix match, as in IPv4. There is no checksum to recompute, which makes forwarding a little cheaper.',
      ],
      messages: [
        { from: 0, to: 1, label: 'IPv6 to 2001:db8:2::5, hop limit 64' },
        { from: 1, to: 2, label: 'hop limit 63' },
      ],
      header: { id: 'ipv6', highlight: ['hop', 'dst'], values: { hop: '63', dst: '2001:db8:2::5' } },
    },
    {
      title: 'Routers never fragment',
      text: [
        'An IPv6 router never splits a packet. If it is too big for the next link, the router drops it and sends ICMPv6 Packet Too Big with the MTU. Only the sender fragments, using a Fragment extension header (44).',
        'Every IPv6 link carries at least 1,280 bytes. Filtering ICMPv6 breaks IPv6 far more than filtering ICMP breaks IPv4: without Packet Too Big, big packets just vanish.',
      ],
      messages: [
        { from: 0, to: 1, label: '1,500 bytes' },
        { from: 1, to: 0, label: 'ICMPv6 Packet Too Big, MTU 1,400' },
      ],
      header: { id: 'icmpv6-ptb', highlight: ['type', 'mtu'], values: { type: '2', mtu: '1400' } },
    },
    {
      title: 'The flow label',
      text: [
        'Routers with several equal paths (ECMP) keep one flow on one path, so its packets arrive in order. In IPv4 that means reading ports from the TCP or UDP header; in IPv6 the sender can put a flow label in the main header instead, which also works past extension headers and through encryption.',
      ],
      header: { id: 'ipv6', highlight: ['flow', 'class'], values: { flow: '0x5a2f1' } },
    },
  ],
}

export const SIX_IN_FOUR: Walkthrough = {
  id: '6in4',
  name: '6in4',
  full: 'IPv6 in IPv4 encapsulation',
  number: 41,
  layer: 3,
  summary: 'Carries IPv6 packets across an IPv4-only network by putting each one inside an IPv4 packet.',
  actors: ['Host A', 'Tunnel end A', 'Tunnel end B', 'Host B'],
  reference: 'RFC 4213',
  azure: 'Not one of the protocols an Azure virtual network carries (TCP, UDP, ESP, AH and ICMP), so a 6in4 tunnel can’t run through one.',
  steps: [
    {
      title: 'Two IPv6 islands',
      text: [
        'Host A and Host B both speak IPv6, but the network between their sites only does IPv4. A tunnel joins them: two routers, each with an IPv4 address the other can reach.',
      ],
      messages: [{ from: 0, to: 1, label: 'IPv6 to 2001:db8:2::5' }],
    },
    {
      title: 'Wrapping',
      text: [
        'Tunnel end A puts the whole IPv6 packet, unchanged, behind a new IPv4 header with Protocol 41. There is no tunnel header in between: the protocol number alone says “an IPv6 packet follows”.',
      ],
      messages: [{ from: 1, to: 2, label: 'IPv4 proto 41 [IPv6 packet]' }],
      header: { id: 'ipv4', highlight: ['protocol', 'src', 'dst'], values: { protocol: '41', src: '192.0.2.1', dst: '198.51.100.1' } },
    },
    {
      title: 'Unwrapping',
      text: [
        'Tunnel end B sees Protocol 41, strips the IPv4 header and routes the IPv6 packet on as if it had arrived on any other interface. To IPv6, the whole IPv4 network is a single hop.',
      ],
      messages: [{ from: 2, to: 3, label: 'IPv6 to 2001:db8:2::5' }],
    },
    {
      title: 'What it costs',
      text: [
        'The extra IPv4 header takes 20 bytes, so the tunnel MTU is 1,480 on a 1,500-byte path.',
        'Protocol 41 has no ports, so most NAT devices can’t pass it. That is why tunnels meant for home networks, such as Teredo, wrap IPv6 in UDP instead.',
      ],
    },
  ],
}
