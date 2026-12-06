/** What the planner hands over: a plain list, Azure CLI or Bicep. */
import { formatCidr } from '../ip/cidr'
import type { SubnetPurposeId } from '../azure/subnet-rules'
import type { PlacedNetwork, PlanLayout } from './layout'

const DELEGATED: Partial<Record<SubnetPurposeId, string>> = {
  'dns-inbound': 'Microsoft.Network/dnsResolvers',
  'dns-outbound': 'Microsoft.Network/dnsResolvers',
}

const placed = (n: PlacedNetwork) => n.subnets.filter((s) => s.cidr)
const deployable = (layout: PlanLayout) => layout.networks.filter((n) => n.spaces.length > 0)

/** Name, prefix and usable hosts, tab separated, one network after the other. */
export function toList(layout: PlanLayout): string {
  const lines: string[] = []
  for (const n of deployable(layout)) {
    if (lines.length) lines.push('')
    lines.push(`# ${n.name}\t${n.spaces.map(formatCidr).join(' ')}`)
    if (n.split) n.split.subnets.forEach((c, i) => lines.push(`${n.name}-${i + 1}\t${formatCidr(c)}\t${n.split!.usable}`))
    for (const s of placed(n)) lines.push(`${s.name}\t${formatCidr(s.cidr!)}\t${s.usable ?? ''}`)
  }
  return `${lines.join('\n')}\n`
}

/** The hub, its gateway, and the spokes it peers with. */
function peering(layout: PlanLayout) {
  const nets = deployable(layout)
  const hub = nets.find((n) => n.role === 'hub')
  const spokes = hub ? nets.filter((n) => n.role === 'spoke') : []
  const gateway = !!hub?.subnets.some((s) => s.purpose === 'gateway' && s.cidr)
  return { hub, spokes, gateway }
}

/** Azure CLI for every network, its subnets, and hub-spoke peerings in both directions. */
export function toAzureCli(layout: PlanLayout): string {
  const lines = ['RG=my-resource-group']
  for (const n of deployable(layout)) {
    lines.push('', `az network vnet create --resource-group "$RG" --name ${n.name} --address-prefixes ${n.spaces.map(formatCidr).join(' ')}`)
    for (const s of placed(n)) {
      const delegation = DELEGATED[s.purpose]
      lines.push(
        `az network vnet subnet create --resource-group "$RG" --vnet-name ${n.name} --name ${s.name} --address-prefixes ${formatCidr(s.cidr!)}${delegation ? ` --delegations ${delegation}` : ''}`,
      )
    }
  }
  const { hub, spokes, gateway } = peering(layout)
  if (hub && spokes.length) {
    lines.push('', '# Peerings, both directions.')
    if (gateway) lines.push('# --use-remote-gateways needs the hub gateway deployed first; leave it off until then.')
    for (const s of spokes)
      lines.push(
        `az network vnet peering create --resource-group "$RG" --name ${hub.name}-to-${s.name} --vnet-name ${hub.name} --remote-vnet ${s.name} --allow-vnet-access --allow-forwarded-traffic${gateway ? ' --allow-gateway-transit' : ''}`,
        `az network vnet peering create --resource-group "$RG" --name ${s.name}-to-${hub.name} --vnet-name ${s.name} --remote-vnet ${hub.name} --allow-vnet-access --allow-forwarded-traffic${gateway ? ' --use-remote-gateways' : ''}`,
      )
  }
  return `${lines.join('\n')}\n`
}

/** A Bicep symbol from a resource name. */
const symbol = (name: string, i: number) => {
  const s = name.replace(/[^A-Za-z0-9_]+(.)?/g, (_, c: string | undefined) => (c ? c.toUpperCase() : '')).replace(/^[^A-Za-z_]+/, '')
  return s ? `${s[0]!.toLowerCase()}${s.slice(1)}` : `vnet${i + 1}`
}

/** Bicep for every network and its subnets, with hub-spoke peerings. */
export function toBicep(layout: PlanLayout): string {
  const nets = deployable(layout)
  const symbols = new Map<PlacedNetwork, string>()
  const used = new Set<string>()
  nets.forEach((n, i) => {
    let s = symbol(n.name, i)
    while (used.has(s)) s = `${s}${i + 1}`
    used.add(s)
    symbols.set(n, s)
  })

  const blocks = ['param location string = resourceGroup().location']
  for (const n of nets) {
    const subnets = placed(n).map((s) => {
      const delegation = DELEGATED[s.purpose]
      const props = delegation
        ? `{\n          addressPrefix: '${formatCidr(s.cidr!)}'\n          delegations: [\n            {\n              name: '${delegation.replace('/', '.')}'\n              properties: { serviceName: '${delegation}' }\n            }\n          ]\n        }`
        : `{ addressPrefix: '${formatCidr(s.cidr!)}' }`
      return `      {\n        name: '${s.name}'\n        properties: ${props}\n      }`
    })
    blocks.push(`resource ${symbols.get(n)} 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${n.name}'
  location: location
  properties: {
    addressSpace: {
      addressPrefixes: [
${n.spaces.map((s) => `        '${formatCidr(s)}'`).join('\n')}
      ]
    }
    subnets: [
${subnets.join('\n')}
    ]
  }
}`)
  }

  const { hub, spokes, gateway } = peering(layout)
  if (hub) {
    for (const s of spokes) {
      const h = symbols.get(hub)!
      const sp = symbols.get(s)!
      blocks.push(`resource ${h}To${sp[0]!.toUpperCase()}${sp.slice(1)} 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-05-01' = {
  parent: ${h}
  name: '${hub.name}-to-${s.name}'
  properties: {
    remoteVirtualNetwork: { id: ${sp}.id }
    allowVirtualNetworkAccess: true
    allowForwardedTraffic: true
    allowGatewayTransit: ${gateway}
  }
}`)
      blocks.push(`resource ${sp}To${h[0]!.toUpperCase()}${h.slice(1)} 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-05-01' = {
  parent: ${sp}
  name: '${s.name}-to-${hub.name}'
  properties: {
    remoteVirtualNetwork: { id: ${h}.id }
    allowVirtualNetworkAccess: true
    allowForwardedTraffic: true
    useRemoteGateways: false${gateway ? ' // true once the hub gateway is deployed' : ''}
  }
}`)
    }
  }
  return `${blocks.join('\n\n')}\n`
}
