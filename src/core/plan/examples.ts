import type { PlanRules } from './layout'

export interface PlanExample {
  id: string
  label: string
  rules: PlanRules
  text: string
}

/** Starting points: the examples the three old tools opened with, as plans. */
export const PLAN_EXAMPLES: PlanExample[] = [
  {
    id: 'subnets',
    label: 'Subnet a prefix',
    rules: 'generic',
    text: `10.20.0.0/24
web 100
app 50
data 20
mgmt 10
`,
  },
  {
    id: 'vnet',
    label: 'Azure VNet',
    rules: 'azure',
    text: `vnet vnet-hub-weu 10.10.0.0/22
  GatewaySubnet 10.10.0.0/27
  AzureFirewallSubnet 10.10.0.64/26
  AzureBastionSubnet 10.10.0.128/26
  snet-dns-inbound 10.10.1.0/28 dns-inbound
  snet-dns-outbound 10.10.1.16/28 dns-outbound
`,
  },
  {
    id: 'hub-spoke',
    label: 'Hub and spokes',
    rules: 'azure',
    text: `supernet 10.20.0.0/16
avoid 10.0.0.0/16 192.168.0.0/16

hub vnet-hub-weu /22
  GatewaySubnet /27
  AzureFirewallSubnet /26
  AzureBastionSubnet /26
  snet-dns-inbound /28 dns-inbound
  snet-dns-outbound /28 dns-outbound

spoke vnet-spoke-prod /20
spoke vnet-spoke-test /21
spoke vnet-spoke-dev /22
`,
  },
]

export const DEFAULT_EXAMPLE = PLAN_EXAMPLES[0]!
