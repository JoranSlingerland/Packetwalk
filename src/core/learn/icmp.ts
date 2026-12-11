import type { Walkthrough } from './types'

export const ICMP: Walkthrough = {
  id: 'icmp',
  name: 'ICMP',
  full: 'Internet Control Message Protocol',
  number: 1,
  layer: 3,
  summary: 'IP’s own messages: echo for ping, and errors telling the sender why a packet didn’t get through.',
  actors: ['Host A', 'Router', 'Host B'],
  reference: 'RFC 792, RFC 1122, RFC 1812, RFC 1191 (path MTU)',
  azure:
    'Ping between VMs works when NSGs allow ICMP, but the Azure default gateway never answers it. Tracert and traceroute work. An NSG rule can match ICMP as a protocol, not single ICMP types.',
  steps: [
    {
      title: 'Ping',
      text: [
        'Ping sends an ICMP echo request (type 8) and the target answers with an echo reply (type 0) carrying the same identifier, sequence number and data. The time between them is the round trip.',
        'ICMP rides directly in IP as protocol 1. It has no ports: NAT and firewalls use the identifier to match replies to requests.',
      ],
      messages: [
        { from: 0, to: 2, label: 'Echo request id=1 seq=1' },
        { from: 2, to: 0, label: 'Echo reply id=1 seq=1' },
      ],
      header: { id: 'icmp-echo', highlight: ['type', 'ident', 'seq'], values: { type: '8', code: '0', ident: '1', seq: '1' } },
    },
    {
      title: 'Errors go back to the source',
      text: [
        'When a router or host can’t deliver a packet, it sends an ICMP error to the packet’s source address, with the original IP header and the first 8 bytes after it attached. Those 8 bytes hold the TCP or UDP ports, so the sender’s system knows which connection failed.',
        'Errors are never sent about other ICMP errors, about fragments other than the first, or to broadcast addresses, so they can’t snowball.',
      ],
      messages: [
        { from: 0, to: 2, label: 'UDP to port 5000' },
        { from: 2, to: 0, label: 'ICMP 3/3: port unreachable' },
      ],
      header: { id: 'icmp-error', highlight: ['type', 'code'], values: { type: '3', code: '3' } },
    },
    {
      title: 'Traceroute',
      text: [
        'Traceroute sends packets with TTL 1, then 2, then 3. Each router that takes the TTL to 0 drops the packet and answers “time exceeded” (type 11) from its own address, and that is how it shows up in the list.',
        'Windows tracert sends echo requests and stops at the echo reply; Linux traceroute sends UDP to high ports and stops at “port unreachable”. A router that doesn’t send time exceeded shows up as * * *, without being broken.',
      ],
      messages: [
        { from: 0, to: 1, label: 'Echo request, TTL 1' },
        { from: 1, to: 0, label: 'ICMP 11/0: time exceeded' },
        { from: 0, to: 2, label: 'Echo request, TTL 2' },
        { from: 2, to: 0, label: 'Echo reply' },
      ],
      header: { id: 'icmp-error', highlight: ['type', 'code'], values: { type: '11', code: '0' } },
    },
    {
      title: 'Fragmentation needed',
      text: [
        'A packet with DF set that is too big for the next link gets “fragmentation needed” (type 3, code 4) back, with the next-hop MTU filled in. The sender lowers its packet size for that destination: path MTU discovery.',
        'This is the ICMP message never to filter. Without it, connections open fine (handshakes are small) and then hang as soon as a full-size packet is sent: a black hole.',
      ],
      messages: [
        { from: 0, to: 1, label: '1,500 bytes, DF set' },
        { from: 1, to: 0, label: 'ICMP 3/4: MTU 1,400' },
        { from: 0, to: 2, label: '1,400 bytes' },
      ],
      header: { id: 'icmp-error', highlight: ['type', 'code', 'mtu'], values: { type: '3', code: '4', mtu: '1400' } },
    },
    {
      title: 'What to allow',
      text: [
        'Blocking all ICMP is a common habit that breaks things. Echo can be filtered at the edge if needed; destination unreachable (above all code 4) and time exceeded should pass. Redirect (type 5) is better ignored by hosts and firewalls.',
      ],
    },
  ],
}

export const ICMPV6: Walkthrough = {
  id: 'icmpv6',
  name: 'ICMPv6',
  full: 'Internet Control Message Protocol for IPv6',
  number: 58,
  layer: 3,
  summary: 'ICMP for IPv6, which also took over ARP’s job and router discovery: IPv6 doesn’t work without it.',
  actors: ['Host', 'Router', 'Other host'],
  reference: 'RFC 4443, RFC 4861 (neighbor discovery), RFC 4890 (filtering advice)',
  steps: [
    {
      title: 'Echo',
      text: ['Ping works as in IPv4, with new numbers: echo request is type 128, echo reply 129. Types 0–127 are errors, 128–255 informational.'],
      messages: [
        { from: 0, to: 2, label: 'Echo request (128)' },
        { from: 2, to: 0, label: 'Echo reply (129)' },
      ],
      header: { id: 'icmpv6-echo', highlight: ['type', 'ident', 'seq'], values: { type: '128', code: '0', ident: '1', seq: '1' } },
    },
    {
      title: 'Router discovery',
      text: [
        'A host asks for routers with a Router Solicitation (133) to ff02::2, all routers. Routers answer, and also send unasked, Router Advertisements (134) with their link-local address, the prefixes on the link, and flags saying whether to use SLAAC or DHCPv6.',
        'A rogue device sending advertisements can make itself everyone’s gateway, which is why switches offer RA guard.',
      ],
      messages: [
        { from: 0, to: 1, label: 'Router Solicitation (133)' },
        { from: 1, to: 0, label: 'Router Advertisement (134)' },
      ],
    },
    {
      title: 'Neighbor discovery',
      text: [
        'Neighbor Solicitation (135) and Neighbor Advertisement (136) replace ARP: “who has this address?” and “I do, at this MAC”. The same pair checks that a neighbour is still reachable and, before a host uses a new address, that nobody else has it (duplicate address detection).',
      ],
      messages: [
        { from: 0, to: 2, label: 'Neighbor Solicitation (135)' },
        { from: 2, to: 0, label: 'Neighbor Advertisement (136)' },
      ],
      header: { id: 'icmpv6-ns', highlight: ['type', 'target'], values: { type: '135', target: '2001:db8:1::5' } },
    },
    {
      title: 'Packet Too Big',
      text: [
        'IPv6 routers never fragment, so Packet Too Big (type 2) is the only way a sender learns a path’s MTU. Dropping it breaks any connection that sends full-size packets.',
      ],
      messages: [
        { from: 0, to: 1, label: '1,500 bytes' },
        { from: 1, to: 0, label: 'Packet Too Big, MTU 1,280' },
      ],
      header: { id: 'icmpv6-ptb', highlight: ['type', 'mtu'], values: { type: '2', mtu: '1280' } },
    },
    {
      title: 'Multicast listeners',
      text: [
        'Multicast Listener Discovery (types 130–132 and 143) tells routers and snooping switches which multicast groups a host wants. Every IPv6 host joins at least its solicited-node groups, so MLD is always there, even on networks that use no multicast on purpose.',
        'Filter with care: echo can go, but Packet Too Big, Destination Unreachable, Time Exceeded, Parameter Problem and neighbor discovery must pass (RFC 4890).',
      ],
    },
  ],
}
