import type { Walkthrough } from './types'

export const TCP: Walkthrough = {
  id: 'tcp',
  name: 'TCP',
  full: 'Transmission Control Protocol',
  number: 6,
  layer: 4,
  summary: 'A reliable, ordered byte stream between two ports, built on top of packets that may be lost, duplicated or reordered.',
  actors: ['Client', 'Server'],
  reference: 'RFC 9293, RFC 7323 (window scale, timestamps), RFC 2018 (SACK), RFC 5681 (congestion control)',
  azure:
    'NSGs are stateful: once a rule allows a connection, its return traffic needs no rule of its own, and removing the rule doesn’t cut connections already open. Over VPN, Microsoft recommends clamping the MSS to 1,350 bytes so segments fit the tunnel.',
  steps: [
    {
      title: 'Ports name the conversation',
      text: [
        'IP gets packets to a machine; ports get them to a program on it. The server listens on a known port (443 for HTTPS); the client’s operating system picks a random high port for its side.',
        'Source address, source port, destination address, destination port and protocol together, the 5-tuple, name one connection. Firewalls, NAT and load balancers all track connections by it.',
      ],
      header: { id: 'tcp', highlight: ['sport', 'dport'], values: { sport: '50812', dport: '443' } },
    },
    {
      title: 'SYN',
      text: [
        'The client opens with a SYN: a segment with no data, the SYN flag set and a random initial sequence number (ISN). Random, so that nobody off the path can guess it and inject data.',
        'The SYN also carries options both sides will use: the largest segment the client accepts (MSS, typically 1,460 = 1,500 MTU minus 40 bytes of IP and TCP header), window scaling and whether selective acknowledgments (SACK) work.',
      ],
      messages: [{ from: 0, to: 1, label: 'SYN seq=1000 MSS=1460' }],
      header: { id: 'tcp', highlight: ['syn', 'seq', 'offset'], values: { syn: '1', seq: '1000', offset: '10' } },
    },
    {
      title: 'SYN-ACK',
      text: [
        'If something listens on the port, the server answers SYN-ACK: its own random sequence number, and an acknowledgment of the client’s SYN. The SYN counts as one byte, so it acknowledges 1001: “the next byte I expect from you”.',
      ],
      messages: [{ from: 1, to: 0, label: 'SYN, ACK seq=5000 ack=1001' }],
      header: { id: 'tcp', highlight: ['syn', 'ackf', 'seq', 'ack'], values: { syn: '1', ackf: '1', seq: '5000', ack: '1001' } },
    },
    {
      title: 'ACK: established',
      text: [
        'The client acknowledges the server’s SYN, and the connection is open on both sides. It took one round trip before any data could flow, which is why latency matters so much for short connections, and why TLS 1.3 and QUIC work hard to save round trips.',
      ],
      messages: [{ from: 0, to: 1, label: 'ACK ack=5001' }],
      header: { id: 'tcp', highlight: ['ackf', 'ack'], values: { ackf: '1', ack: '5001' } },
    },
    {
      title: 'Data and acknowledgments',
      text: [
        'Sequence numbers count bytes, not segments. The client sends 1,000 bytes starting at 1001; the server acknowledges 2001, the next byte it expects. Acknowledgments are cumulative: ack 2001 confirms everything before it.',
        'Each acknowledgment also carries a window: how much more the receiver can buffer. The sender never has more unacknowledged data out than that (flow control).',
      ],
      messages: [
        { from: 0, to: 1, label: 'seq=1001, 1,000 bytes' },
        { from: 1, to: 0, label: 'ACK ack=2001 win=64,240' },
      ],
      header: { id: 'tcp', highlight: ['seq', 'ack', 'window'], values: { seq: '1001', ack: '2001', window: '64240' } },
    },
    {
      title: 'Loss and retransmission',
      text: [
        'A segment is lost. The server keeps acknowledging the last byte it has in order; when the client sees three duplicate acknowledgments it resends the missing segment straight away (fast retransmit). If nothing comes back at all, a timer fires and it resends then.',
        'Loss is also TCP’s signal that the network is full: the sender halves its congestion window and grows it again slowly. That is why a lossy path is slow even when it has bandwidth to spare.',
      ],
      messages: [
        { from: 0, to: 1, label: 'seq=2001', lost: true },
        { from: 0, to: 1, label: 'seq=3001' },
        { from: 1, to: 0, label: 'ACK ack=2001 (duplicate)' },
        { from: 0, to: 1, label: 'seq=2001 (resent)' },
        { from: 1, to: 0, label: 'ACK ack=4001' },
      ],
      header: { id: 'tcp', highlight: ['seq', 'ack'] },
    },
    {
      title: 'Closing',
      text: [
        'Each direction closes on its own. The side done sending sends FIN; the other acknowledges it, finishes its own data and sends its FIN.',
        'The side that closed first then waits in TIME_WAIT (up to a few minutes) before its port can be reused for the same peer, so stray old segments can’t land in a new connection.',
      ],
      messages: [
        { from: 0, to: 1, label: 'FIN' },
        { from: 1, to: 0, label: 'ACK' },
        { from: 1, to: 0, label: 'FIN' },
        { from: 0, to: 1, label: 'ACK' },
      ],
      header: { id: 'tcp', highlight: ['fin', 'ackf'], values: { fin: '1' } },
    },
    {
      title: 'Reset: nobody home',
      text: [
        'A SYN to a port where nothing listens gets a RST back straight away: the port is closed. A firewall that drops the SYN instead sends nothing, and the client retries until it gives up: the port is filtered. The Port checker tells these apart in exactly this way.',
        'RST also ends a connection abruptly, for example when a firewall or load balancer has forgotten an idle connection and a late segment arrives.',
      ],
      messages: [
        { from: 0, to: 1, label: 'SYN to port 8080' },
        { from: 1, to: 0, label: 'RST, ACK' },
      ],
      header: { id: 'tcp', highlight: ['rst', 'ackf'], values: { rst: '1', ackf: '1' } },
    },
  ],
}

export const UDP: Walkthrough = {
  id: 'udp',
  name: 'UDP',
  full: 'User Datagram Protocol',
  number: 17,
  layer: 4,
  summary: 'Ports and a checksum on top of IP, and nothing else: no connection, no order, no retransmission.',
  actors: ['Client', 'Server'],
  reference: 'RFC 768, RFC 8085 (usage guidelines)',
  azure:
    'Azure keeps UDP ports 4791 and 65330 for the host. A DHCP server in a VNet can’t be reached directly by unicast from on-premises clients (UDP 68 to 67); go through a DHCP relay agent.',
  steps: [
    {
      title: 'Eight bytes of header',
      text: [
        'UDP adds ports, a length and a checksum to IP. That is all. The program hands UDP a message; UDP sends it as one datagram and the receiver gets it as one message, or not at all.',
      ],
      header: { id: 'udp', highlight: ['sport', 'dport', 'length', 'checksum'], values: { sport: '53124', dport: '53', length: '41' } },
    },
    {
      title: 'Ask and answer',
      text: ['A DNS lookup is the classic case: one question, one answer, no handshake first. That saves the round trip TCP would spend opening a connection.'],
      messages: [
        { from: 0, to: 1, label: 'DNS query www.example.com A' },
        { from: 1, to: 0, label: 'DNS answer 203.0.113.10' },
      ],
    },
    {
      title: 'When something is lost',
      text: [
        'UDP doesn’t notice loss. If the query or the answer disappears, the client hears nothing and its own timer decides when to ask again. Every UDP program does its own retries, ordering and pacing, or lives without them (voice and video would rather skip a moment than wait for it).',
      ],
      messages: [
        { from: 0, to: 1, label: 'DNS query', lost: true },
        { from: 0, to: 1, label: 'DNS query (retry after 1 s)' },
        { from: 1, to: 0, label: 'DNS answer' },
      ],
    },
    {
      title: 'A closed port',
      text: [
        'With nothing listening, the server’s system may send ICMP “port unreachable” back. Many firewalls drop that, and an open port that ignores bad input also stays silent, so silence proves nothing. That is why the Port checker only does TCP.',
      ],
      messages: [
        { from: 0, to: 1, label: 'UDP to port 5000' },
        { from: 1, to: 0, label: 'ICMP 3/3: port unreachable' },
      ],
    },
    {
      title: 'Building on UDP',
      text: [
        'Because UDP adds almost nothing, new protocols build on it rather than asking every router and firewall to learn a new IP protocol number. QUIC, under HTTP/3, does its own handshake, encryption, retransmission and congestion control inside UDP datagrams to port 443. WireGuard and IPsec NAT traversal ride on UDP for the same reason.',
      ],
    },
  ],
}

export const SCTP: Walkthrough = {
  id: 'sctp',
  name: 'SCTP',
  full: 'Stream Control Transmission Protocol',
  number: 132,
  layer: 4,
  summary: 'Reliable like TCP, but carrying messages instead of a byte stream, over several streams and several addresses at once.',
  actors: ['Client', 'Server'],
  reference: 'RFC 9260',
  azure:
    'Not one of the protocols an Azure virtual network carries (TCP, UDP, ESP, AH and ICMP). WebRTC data channels still work: they run SCTP over DTLS over UDP.',
  steps: [
    {
      title: 'Why another transport',
      text: [
        'SCTP came from telephone signalling, which needs messages that arrive reliably, independent flows that don’t wait on each other, and a connection that survives one network link failing. It carries telephone and mobile network signalling (SIGTRAN for SS7, Diameter, S1AP) and, inside UDP, the data channels in WebRTC.',
        'A packet is a common header followed by chunks: control and data chunks can share one packet.',
      ],
      header: { id: 'sctp', highlight: ['sport', 'dport', 'vtag', 'ctype'] },
    },
    {
      title: 'A four-way handshake',
      text: [
        'The client sends INIT. The server answers INIT ACK carrying a signed state cookie, and keeps no state at all yet. Only when the client echoes the cookie (COOKIE ECHO) does the server build the association and answer COOKIE ACK.',
        'A flood of fake INITs therefore fills no table on the server, the weakness TCP’s SYN floods exploit. COOKIE ECHO can already carry data, so it costs no more round trips than TCP.',
      ],
      messages: [
        { from: 0, to: 1, label: 'INIT' },
        { from: 1, to: 0, label: 'INIT ACK + cookie' },
        { from: 0, to: 1, label: 'COOKIE ECHO' },
        { from: 1, to: 0, label: 'COOKIE ACK' },
      ],
      header: { id: 'sctp', highlight: ['ctype', 'vtag'], values: { ctype: '1', vtag: '0' } },
    },
    {
      title: 'Messages over streams',
      text: [
        'DATA chunks carry whole messages, each with a transmission sequence number (TSN) for reliability and a stream number for ordering. Order is only kept within a stream, so a lost message in stream 1 doesn’t hold up stream 2: no head-of-line blocking across streams. The receiver reports what it has with SACK chunks.',
      ],
      messages: [
        { from: 0, to: 1, label: 'DATA TSN 1, stream 1' },
        { from: 0, to: 1, label: 'DATA TSN 2, stream 2' },
        { from: 1, to: 0, label: 'SACK cum TSN 2' },
      ],
      header: { id: 'sctp', highlight: ['ctype', 'cflags', 'clength'], values: { ctype: '0' } },
    },
    {
      title: 'Several addresses',
      text: [
        'Each end can list several addresses in the handshake. One path is primary; HEARTBEAT chunks keep checking the others, and when the primary fails the association carries on over another (multi-homing).',
      ],
      messages: [
        { from: 0, to: 1, label: 'HEARTBEAT (second path)' },
        { from: 1, to: 0, label: 'HEARTBEAT ACK' },
      ],
    },
    {
      title: 'Shutting down',
      text: [
        'There is no half-closed state as in TCP: SHUTDOWN, SHUTDOWN ACK and SHUTDOWN COMPLETE close both directions at once, after outstanding data is delivered.',
      ],
      messages: [
        { from: 0, to: 1, label: 'SHUTDOWN' },
        { from: 1, to: 0, label: 'SHUTDOWN ACK' },
        { from: 0, to: 1, label: 'SHUTDOWN COMPLETE' },
      ],
    },
  ],
}
