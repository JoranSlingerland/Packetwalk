import { classifyIp } from '../ip/classify'
import { compareCidr, firstAddress, formatCidr, overlaps, parseCidrDetailed, sizeOf, type Cidr } from '../ip/cidr'
import { subtract } from '../ip/range'
import { AZURE_IPV4_MAX_PREFIX, AZURE_IPV4_MIN_PREFIX, purposeById, type SubnetPurposeId } from './subnet-rules'
import { analyzePlan, newSubnet, planToParams, type Issue, type VnetPlan } from './vnet-plan'

export interface SpokeSpec {
  name: string
  prefix: number
}

export interface HubSpokeSpec {
  supernet: string
  hubName: string
  hubPrefix: number
  /** Special subnets to place in the hub. */
  hubSubnets: SubnetPurposeId[]
  spokes: SpokeSpec[]
  /** Ranges already used elsewhere (on-premises, other clouds); the design carves around them. */
  onPrem: string[]
}

export interface DesignedVnet {
  role: 'hub' | 'spoke'
  name: string
  prefix: number
  cidr?: Cidr
  /** The VNet as a planner plan, with the hub's special subnets placed. */
  plan?: VnetPlan
  issues: Issue[]
}

export interface OnPremRange {
  text: string
  parsed?: Cidr
  insideSupernet: boolean
}

export interface HubSpokeDesign {
  supernet?: Cidr
  vnets: DesignedVnet[]
  onPrem: OnPremRange[]
  /** Unused blocks of the supernet, after the VNets and on-prem ranges. */
  free: Cidr[]
  issues: Issue[]
  errors: number
  warnings: number
}

/** Special subnets a hub can hold, in the order they are placed. */
export const HUB_SUBNET_CHOICES: SubnetPurposeId[] = ['gateway', 'firewall', 'firewall-management', 'bastion', 'route-server', 'dns-inbound', 'dns-outbound']

function parse(text: string): { cidr?: Cidr; error?: string } {
  try {
    const d = parseCidrDetailed(text)
    if (d.cidr.version !== 4) return { error: `${text}: the designer handles IPv4 for now` }
    if (d.hostBitsSet) return { error: `${text} has host bits set; did you mean ${formatCidr(d.cidr)}?` }
    return { cidr: d.cidr }
  } catch {
    return { error: `"${text}" is not a prefix like 10.0.0.0/16` }
  }
}

/** The first free block, by address, that holds a /prefix; the block's start is aligned for it. */
function takeFirst(free: Cidr[], prefix: number): Cidr | undefined {
  const block = [...free].sort(compareCidr).find((c) => c.prefix <= prefix)
  return block && { version: block.version, network: block.network, prefix }
}

/** Carves a hub and its spokes out of one supernet, around the on-prem ranges, and checks the result. */
export function designHubSpoke(spec: HubSpokeSpec): HubSpokeDesign {
  const issues: Issue[] = []
  const sup = spec.supernet.trim() ? parse(spec.supernet.trim()) : { error: 'Add a supernet, e.g. 10.20.0.0/16' }
  if (sup.error) issues.push({ severity: 'error', message: sup.error })
  const supernet = sup.cidr
  if (supernet) {
    const category = classifyIp(firstAddress(supernet)).category
    if (category !== 'private' && category !== 'shared') issues.push({ severity: 'warning', message: 'The supernet is not a private range (RFC 1918)' })
  }

  const onPrem: OnPremRange[] = spec.onPrem
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text) => {
      const r = parse(text)
      if (r.error) issues.push({ severity: 'error', message: `On-prem: ${r.error}` })
      const insideSupernet = !!(r.cidr && supernet && overlaps(r.cidr, supernet))
      if (insideSupernet) issues.push({ severity: 'info', message: `${text} overlaps the supernet; no VNet is placed on it` })
      return { text, parsed: r.cidr, insideSupernet }
    })

  let free = supernet
    ? subtract(
        [supernet],
        onPrem.flatMap((o) => (o.parsed ? [o.parsed] : [])),
      )
    : []

  const wanted: { role: 'hub' | 'spoke'; name: string; prefix: number }[] = [
    { role: 'hub', name: spec.hubName, prefix: spec.hubPrefix },
    ...spec.spokes.map((s) => ({ role: 'spoke' as const, ...s })),
  ]
  const names = new Map<string, number>()
  for (const w of wanted) names.set(w.name.trim().toLowerCase(), (names.get(w.name.trim().toLowerCase()) ?? 0) + 1)

  const vnets: DesignedVnet[] = wanted.map((w) => {
    const own: Issue[] = []
    const name = w.name.trim()
    if (!name) own.push({ severity: 'error', message: 'Needs a name' })
    else if ((names.get(name.toLowerCase()) ?? 0) > 1) own.push({ severity: 'error', message: `The name ${name} is used twice` })
    if (w.prefix > AZURE_IPV4_MIN_PREFIX || w.prefix < AZURE_IPV4_MAX_PREFIX)
      own.push({ severity: 'error', message: `A VNet is /${AZURE_IPV4_MAX_PREFIX} to /${AZURE_IPV4_MIN_PREFIX}` })
    const cidr = supernet ? takeFirst(free, w.prefix) : undefined
    if (cidr) free = subtract(free, [cidr])
    else if (supernet) own.push({ severity: 'error', message: `No room left in the supernet for a /${w.prefix}` })

    let plan: VnetPlan | undefined
    if (cidr) {
      plan = { name, spaces: [formatCidr(cidr)], subnets: [] }
      if (w.role === 'hub') {
        for (const id of HUB_SUBNET_CHOICES.filter((c) => spec.hubSubnets.includes(c))) plan.subnets.push(newSubnet(plan, id))
        for (const s of analyzePlan(plan).subnets)
          if (s.issues.some((i) => i.severity === 'error')) own.push({ severity: 'error', message: `${s.name} doesn't fit: the hub needs to be larger` })
      }
    }
    return { role: w.role, name, prefix: w.prefix, cidr, plan, issues: own }
  })

  const all = [...issues, ...vnets.flatMap((v) => v.issues)]
  return {
    supernet,
    vnets,
    onPrem,
    free: [...free].sort(compareCidr),
    issues,
    errors: all.filter((i) => i.severity === 'error').length,
    warnings: all.filter((i) => i.severity === 'warning').length,
  }
}

/** Addresses in placed VNets, and in the supernet. */
export function designUsage(d: HubSpokeDesign): { used: bigint; size: bigint } {
  return { used: d.vnets.reduce((n, v) => n + (v.cidr ? sizeOf(v.cidr) : 0n), 0n), size: d.supernet ? sizeOf(d.supernet) : 0n }
}

/** A link to the VNet planner with this VNet loaded. */
export function plannerHref(plan: VnetPlan): string {
  return `/vnet-planner?${new URLSearchParams(planToParams(plan)).toString()}`
}

// --- URL form ---

export interface HubSpokeParams {
  supernet: string
  hub: string
  hubsubnets: string
  spokes: string
  onprem: string
}

export function specToParams(s: HubSpokeSpec): HubSpokeParams {
  return {
    supernet: s.supernet,
    hub: `${s.hubName}:${s.hubPrefix}`,
    hubsubnets: s.hubSubnets.join(','),
    spokes: s.spokes.map((x) => `${x.name}:${x.prefix}`).join(','),
    onprem: s.onPrem.join(','),
  }
}

const prefixOf = (text: string | undefined, fallback: number) => {
  const n = Number(text?.replace('/', ''))
  return Number.isInteger(n) && n >= 0 && n <= 32 ? n : fallback
}

export function specFromParams(p: HubSpokeParams): HubSpokeSpec {
  const [hubName = '', hubPrefix] = p.hub.split(':')
  return {
    supernet: p.supernet,
    hubName,
    hubPrefix: prefixOf(hubPrefix, 22),
    hubSubnets: p.hubsubnets
      .split(',')
      .filter((x): x is SubnetPurposeId => HUB_SUBNET_CHOICES.includes(x as SubnetPurposeId))
      .filter((x, i, all) => all.indexOf(x) === i),
    spokes: p.spokes
      .split(',')
      .filter(Boolean)
      .map((part) => {
        const [name = '', prefix] = part.split(':')
        return { name, prefix: prefixOf(prefix, 24) }
      }),
    onPrem: p.onprem
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  }
}

// --- Export ---

/** Azure CLI for every VNet, the hub's subnets and the peerings in both directions. */
export function toHubSpokeCli(d: HubSpokeDesign): string {
  const placed = d.vnets.filter((v) => v.cidr && v.plan)
  const hub = placed.find((v) => v.role === 'hub')
  const gateway = !!hub?.plan?.subnets.some((s) => s.purpose === 'gateway')
  const lines = ['RG=my-resource-group', '']
  for (const v of placed) {
    lines.push(`az network vnet create --resource-group "$RG" --name ${v.name} --address-prefixes ${formatCidr(v.cidr!)}`)
    for (const s of analyzePlan(v.plan!).subnets.filter((x) => x.parsed)) {
      const delegate = s.purpose === 'dns-inbound' || s.purpose === 'dns-outbound' ? ' --delegations Microsoft.Network/dnsResolvers' : ''
      lines.push(
        `az network vnet subnet create --resource-group "$RG" --vnet-name ${v.name} --name ${s.name} --address-prefixes ${formatCidr(s.parsed!)}${delegate}`,
      )
    }
  }
  const spokes = placed.filter((v) => v.role === 'spoke')
  if (hub && spokes.length > 0) {
    lines.push('', '# Peerings, both directions.')
    if (gateway) lines.push('# --use-remote-gateways needs the hub gateway deployed first; leave it off until then.')
    for (const s of spokes) {
      lines.push(
        `az network vnet peering create --resource-group "$RG" --name ${hub.name}-to-${s.name} --vnet-name ${hub.name} --remote-vnet ${s.name} --allow-vnet-access --allow-forwarded-traffic${gateway ? ' --allow-gateway-transit' : ''}`,
        `az network vnet peering create --resource-group "$RG" --name ${s.name}-to-${hub.name} --vnet-name ${s.name} --remote-vnet ${hub.name} --allow-vnet-access --allow-forwarded-traffic${gateway ? ' --use-remote-gateways' : ''}`,
      )
    }
  }
  return `${lines.join('\n')}\n`
}

export const hubSubnetLabel = (id: SubnetPurposeId) => purposeById(id).requiredName ?? purposeById(id).defaultName
