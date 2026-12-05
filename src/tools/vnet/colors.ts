import type { SubnetPurposeId } from '@/core/azure/subnet-rules'

/** One colour per subnet purpose, so maps and lists read together. */
export const PURPOSE_COLOR: Record<SubnetPurposeId, string> = {
  workload: 'bg-pair-green/80',
  gateway: 'bg-pair-blue/80',
  firewall: 'bg-pair-orange/85',
  'firewall-management': 'bg-pair-orange/55',
  bastion: 'bg-pair-brown/80',
  'route-server': 'bg-sky-500/80',
  'app-gateway': 'bg-violet-500/75',
  'dns-inbound': 'bg-teal-500/75',
  'dns-outbound': 'bg-teal-500/50',
}
