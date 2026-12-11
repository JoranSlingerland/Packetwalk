import type { Walkthrough } from './types'

export const OSPF: Walkthrough = {
  id: 'ospf',
  name: 'OSPF',
  full: 'Open Shortest Path First',
  number: 89,
  layer: 3,
  summary: 'Routers on one network share a map of every link, and each works out its own shortest paths from it.',
  actors: ['Router A', 'Router B'],
  reference: 'RFC 2328 (OSPFv2), RFC 5340 (OSPFv3)',
  azure:
    'OSPF needs multicast, which Azure virtual networks block, so it can’t run between VMs. Azure exchanges routes with BGP instead: VPN Gateway, ExpressRoute and Route Server all speak BGP.',
  steps: [
    {
      title: 'Straight on IP',
      text: [
        'OSPF uses neither TCP nor UDP: it is IP protocol 89, sent to multicast 224.0.0.5 (all OSPF routers) with TTL 1, so it never leaves the link. Each router has a router ID and puts each interface in an area; area 0 is the backbone the others connect to.',
      ],
      header: { id: 'ospf', highlight: ['version', 'type', 'router', 'area'], values: { version: '2', type: '1', router: '1.1.1.1', area: '0.0.0.0' } },
    },
    {
      title: 'Hello',
      text: [
        'Every 10 seconds (on Ethernet) each router sends a Hello listing the neighbours it has heard. Once a router sees its own ID in the other’s Hello, the two are neighbours. They must agree on area, subnet, hello and dead intervals and authentication, or they never get further: the most common reason OSPF won’t come up.',
        'Four missed Hellos (the 40-second dead interval) and the neighbour is declared down.',
      ],
      messages: [
        { from: 0, to: 1, label: 'Hello (I know: nobody)' },
        { from: 1, to: 0, label: 'Hello (I know: 1.1.1.1)' },
        { from: 0, to: 1, label: 'Hello (I know: 2.2.2.2)' },
      ],
      header: { id: 'ospf', highlight: ['type', 'area', 'autype'], values: { type: '1', area: '0.0.0.0', autype: '0' } },
    },
    {
      title: 'Designated router',
      text: [
        'On a shared segment with many routers, full adjacencies between all of them would flood far too much. They elect a designated router (and a backup) by priority, then router ID; everyone syncs only with those two, which listen on 224.0.0.6.',
      ],
    },
    {
      title: 'Synchronising the database',
      text: [
        'New neighbours compare databases: Database Description packets list what each has, Link State Requests ask for what is missing, Link State Updates deliver it and Link State Acknowledgments confirm. Then the adjacency is Full and both hold the same map.',
      ],
      messages: [
        { from: 0, to: 1, label: 'Database Description' },
        { from: 1, to: 0, label: 'Database Description' },
        { from: 0, to: 1, label: 'Link State Request' },
        { from: 1, to: 0, label: 'Link State Update' },
        { from: 0, to: 1, label: 'Link State Ack' },
      ],
      header: { id: 'ospf', highlight: ['type'], values: { type: '2 → 5' } },
    },
    {
      title: 'Shortest paths',
      text: [
        'Each router runs Dijkstra’s algorithm over the shared map, with itself at the root and interface costs as distances (by default, based on bandwidth), and installs the results as routes.',
        'When a link changes, the routers next to it flood a new link state advertisement and everyone recalculates. Because all hold the same map, they agree on paths and loops don’t form.',
      ],
      messages: [{ from: 1, to: 0, label: 'Link State Update: link down' }],
    },
  ],
}

export const VRRP: Walkthrough = {
  id: 'vrrp',
  name: 'VRRP',
  full: 'Virtual Router Redundancy Protocol',
  number: 112,
  layer: 3,
  summary: 'Two or more routers share one gateway address; if the active one fails, another takes the address over.',
  actors: ['Router A (master)', 'Router B (backup)', 'Host'],
  reference: 'RFC 9568 (VRRPv3)',
  azure:
    'VRRP doesn’t work in Azure: it needs multicast, and moving an address by gratuitous ARP needs a layer 2 network, neither of which a virtual network has. Put NVAs behind an internal Standard Load Balancer with health probes (HA ports) instead.',
  steps: [
    {
      title: 'One gateway, two routers',
      text: [
        'Hosts have one default gateway. To survive a router failure, two routers share a virtual IP (say 10.0.0.1) and a virtual MAC, 00-00-5E-00-01-xx where xx is the virtual router ID. Hosts point at the virtual IP and never know which router answers.',
      ],
      header: { id: 'vrrp', highlight: ['vrid', 'count'], values: { vrid: '10', count: '1' } },
    },
    {
      title: 'The master advertises',
      text: [
        'The router with the highest priority becomes master. It answers ARP for the virtual IP with the virtual MAC and sends an advertisement every second to 224.0.0.18, IP protocol 112, with TTL 255. Receivers drop any advertisement whose TTL isn’t 255, so it can only come from the same link.',
      ],
      messages: [
        { from: 0, to: 1, label: 'Advertisement, priority 200' },
        { from: 2, to: 0, label: 'ARP: who has 10.0.0.1?' },
        { from: 0, to: 2, label: 'at 00-00-5E-00-01-0A' },
      ],
      header: { id: 'vrrp', highlight: ['priority', 'interval'], values: { priority: '200', interval: '100' } },
    },
    {
      title: 'The master fails',
      text: [
        'The backup expects an advertisement every interval. After about three missed (the master-down interval, plus a small skew based on priority so backups don’t all jump at once), it declares itself master.',
      ],
      messages: [{ from: 0, to: 1, label: 'Advertisement', lost: true }],
    },
    {
      title: 'Taking over',
      text: [
        'The new master sends a gratuitous ARP for the virtual IP from the virtual MAC. The MAC stays the same, but switches see it arrive on a new port and move it. Hosts change nothing: their ARP cache is still right.',
        'With preemption on (the default), the old master takes over again when it returns with its higher priority.',
      ],
      messages: [
        { from: 1, to: 2, label: 'Gratuitous ARP 10.0.0.1' },
        { from: 1, to: 0, label: 'Advertisement, priority 100' },
      ],
      header: { id: 'vrrp', highlight: ['priority'], values: { priority: '100' } },
    },
  ],
}
