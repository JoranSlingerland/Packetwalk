/**
 * The explainer topic for each IP protocol number, kept apart from the
 * explainers themselves so pages linking to them don't load all the text.
 */
export const TOPIC_BY_PROTOCOL: Record<number, string> = {
  1: 'icmp',
  6: 'tcp',
  17: 'udp',
  41: '6in4',
  47: 'gre',
  50: 'esp',
  51: 'ah',
  58: 'icmpv6',
  89: 'ospf',
  112: 'vrrp',
  132: 'sctp',
}
