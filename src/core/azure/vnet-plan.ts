import { classifyIp } from '../ip/classify'
import { compareCidr, containsCidr, firstAddress, formatCidr, overlaps, parseCidr, parseCidrDetailed, sizeOf, type Cidr } from '../ip/cidr'
import { subtract } from '../ip/range'
import {
  AZURE_IPV4_MAX_PREFIX,
  AZURE_IPV4_MIN_PREFIX,
  AZURE_RESERVED_PER_SUBNET,
  AZURE_VNET_DISALLOWED,
  purposeById,
  purposeForName,
  type SubnetPurposeId,
} from './subnet-rules'

export interface PlanSubnet {
  name: string
  /** A placed prefix like 10.0.1.0/24, or just a size like /24 while it has no place yet. */
  cidr: string
  purpose: SubnetPurposeId
}

export interface VnetPlan {
  name: string
  /** Address spaces, as typed. */
  spaces: string[]
  subnets: PlanSubnet[]
}

export type Severity = 'error' | 'warning' | 'info'

export interface Issue {
  severity: Severity
  message: string
}

export interface AnalyzedSubnet extends PlanSubnet {
  index: number
  parsed?: Cidr
  /** The size asked for, also when not placed yet. */
  prefix?: number
  /** Addresses left after Azure's five reserved ones. */
  usable?: bigint
  /** Index of the address space it sits in. */
  space?: number
  issues: Issue[]
}

export interface SpaceUse {
  index: number
  text: string
  parsed?: Cidr
  size: bigint
  used: bigint
  /** Unused blocks, as CIDRs in address order. */
  free: Cidr[]
  /** Subnets inside it, in address order. */
  subnets: number[]
  issues: Issue[]
}

export interface PlanAnalysis {
  spaces: SpaceUse[]
  subnets: AnalyzedSubnet[]
  issues: Issue[]
  errors: number
  warnings: number
}

// Azure resource names for subnets: 1–80 characters; letters, digits, underscores, periods and hyphens;
// starting with a letter or digit, ending with a letter, digit or underscore.
const SUBNET_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,78}[A-Za-z0-9_])?$/

const sizeOnly = (text: string) => {
  const m = /^\s*\/(\d{1,2})\s*$/.exec(text)
  return m ? Number(m[1]) : undefined
}

function readCidr(text: string, what: string, issues: Issue[]): Cidr | undefined {
  try {
    const d = parseCidrDetailed(text)
    if (d.hostBitsSet) {
      issues.push({ severity: 'error', message: `${text} has host bits set; did you mean ${formatCidr(d.cidr)}?` })
      return undefined
    }
    if (d.cidr.version !== 4) {
      issues.push({ severity: 'error', message: `The planner handles IPv4 ${what}s for now` })
      return undefined
    }
    return d.cidr
  } catch {
    issues.push({ severity: 'error', message: `"${text}" is not a ${what} like 10.0.0.0/16` })
    return undefined
  }
}

/** Checks a plan against Azure's rules and works out where every address goes. */
export function analyzePlan(plan: VnetPlan): PlanAnalysis {
  const issues: Issue[] = []
  if (!plan.spaces.some((s) => s.trim())) issues.push({ severity: 'error', message: 'Add an address space, e.g. 10.0.0.0/16' })

  const spaces: SpaceUse[] = plan.spaces.map((text, index) => {
    const own: Issue[] = []
    const parsed = text.trim() ? readCidr(text.trim(), 'address space', own) : undefined
    if (parsed) {
      if (parsed.prefix < AZURE_IPV4_MAX_PREFIX) own.push({ severity: 'error', message: `Larger than Azure's maximum of /${AZURE_IPV4_MAX_PREFIX}` })
      if (parsed.prefix > AZURE_IPV4_MIN_PREFIX) own.push({ severity: 'error', message: `Smaller than Azure's minimum of /${AZURE_IPV4_MIN_PREFIX}` })
      for (const d of AZURE_VNET_DISALLOWED)
        if (overlaps(parsed, parseCidr(d.cidr)))
          own.push({ severity: 'error', message: `Overlaps ${d.cidr} (${d.label}), which Azure doesn't allow in a VNet` })
      const category = classifyIp(firstAddress(parsed)).category
      if (category !== 'private' && category !== 'shared')
        own.push({
          severity: 'warning',
          message: 'Not a private range (RFC 1918). Only use public addresses you own: traffic to their real owners would stay inside the VNet.',
        })
    }
    return { index, text: text.trim(), parsed, size: parsed ? sizeOf(parsed) : 0n, used: 0n, free: [], subnets: [], issues: own }
  })
  for (const a of spaces)
    for (const b of spaces)
      if (a.index < b.index && a.parsed && b.parsed && overlaps(a.parsed, b.parsed))
        a.issues.push({ severity: 'error', message: `Overlaps address space ${b.text}` })

  const names = new Map<string, number>()
  for (const s of plan.subnets) names.set(s.name.trim().toLowerCase(), (names.get(s.name.trim().toLowerCase()) ?? 0) + 1)

  const subnets: AnalyzedSubnet[] = plan.subnets.map((s, index) => {
    const own: Issue[] = []
    const purpose = purposeById(s.purpose)
    const name = s.name.trim()
    if (!name) own.push({ severity: 'error', message: 'Needs a name' })
    else if (!SUBNET_NAME.test(name))
      own.push({ severity: 'error', message: 'Names use letters, digits, _ . - (1–80), start with a letter or digit and end with a letter, digit or _' })
    if (name && (names.get(name.toLowerCase()) ?? 0) > 1) own.push({ severity: 'error', message: `The name ${name} is used twice` })
    if (purpose.requiredName && name !== purpose.requiredName)
      own.push({ severity: 'error', message: `${purpose.label} needs a subnet named exactly ${purpose.requiredName}` })
    const implied = purposeForName(name)
    if (implied && implied.id !== purpose.id)
      own.push({ severity: 'warning', message: `${implied.requiredName} is reserved for ${implied.label}; set that as its purpose to check its rules` })

    const wanted = sizeOnly(s.cidr)
    const parsed = wanted === undefined ? readCidr(s.cidr.trim(), 'subnet', own) : undefined
    const prefix = parsed?.prefix ?? wanted
    if (wanted !== undefined) own.push({ severity: 'error', message: `Not placed yet: no free /${wanted} in the address space` })
    if (prefix !== undefined) {
      if (prefix > purpose.minPrefix) own.push({ severity: 'error', message: `Too small: ${purpose.label} needs /${purpose.minPrefix} or larger` })
      else if (purpose.recommendedPrefix !== undefined && prefix > purpose.recommendedPrefix)
        own.push({ severity: 'warning', message: `Smaller than the recommended /${purpose.recommendedPrefix}: ${purpose.recommendedWhy}` })
      if (purpose.maxPrefix !== undefined && prefix < purpose.maxPrefix)
        own.push({ severity: 'error', message: `Too large: ${purpose.label} takes /${purpose.maxPrefix} at most` })
      if (prefix < AZURE_IPV4_MAX_PREFIX) own.push({ severity: 'error', message: `Larger than Azure's maximum of /${AZURE_IPV4_MAX_PREFIX}` })
    }
    let space: number | undefined
    if (parsed) {
      space = spaces.find((sp) => sp.parsed && containsCidr(sp.parsed, parsed))?.index
      if (space === undefined) own.push({ severity: 'error', message: 'Outside every address space' })
    }
    const size = parsed ? sizeOf(parsed) : undefined
    return {
      ...s,
      index,
      parsed,
      prefix,
      space,
      usable: size !== undefined && size > AZURE_RESERVED_PER_SUBNET ? size - AZURE_RESERVED_PER_SUBNET : undefined,
      issues: own,
    }
  })

  for (const a of subnets)
    for (const b of subnets)
      if (a.index !== b.index && a.parsed && b.parsed && overlaps(a.parsed, b.parsed))
        a.issues.push({ severity: 'error', message: `Overlaps ${b.name || 'another subnet'} (${formatCidr(b.parsed)})` })

  for (const sp of spaces) {
    if (!sp.parsed) continue
    const inside = subnets.filter((s) => s.space === sp.index && s.parsed).sort((a, b) => compareCidr(a.parsed!, b.parsed!))
    sp.subnets = inside.map((s) => s.index)
    sp.free = subtract(
      [sp.parsed],
      inside.map((s) => s.parsed!),
    )
    sp.used = sp.size - sp.free.reduce((n, c) => n + sizeOf(c), 0n)
  }

  const all = [...issues, ...spaces.flatMap((s) => s.issues), ...subnets.flatMap((s) => s.issues)]
  return { spaces, subnets, issues, errors: all.filter((i) => i.severity === 'error').length, warnings: all.filter((i) => i.severity === 'warning').length }
}

/** All free blocks of the plan, ignoring one subnet (the one being moved). */
function freeBlocks(plan: VnetPlan, ignore?: number): Cidr[] {
  const a = analyzePlan({ ...plan, subnets: plan.subnets.filter((_, i) => i !== ignore) })
  return a.spaces.flatMap((s) => s.free)
}

/**
 * Where a new /prefix would go: the smallest free block that fits, then the
 * lowest address, so big blocks stay whole for big subnets.
 */
export function findPlace(plan: VnetPlan, prefix: number, ignore?: number): Cidr | undefined {
  const fits = freeBlocks(plan, ignore).filter((c) => c.prefix <= prefix)
  fits.sort((a, b) => b.prefix - a.prefix || compareCidr(a, b))
  const block = fits[0]
  return block && { version: block.version, network: block.network, prefix }
}

/** Places every subnet again, largest first, packed from the start of the address spaces. */
export function repack(plan: VnetPlan): VnetPlan {
  const sizes = plan.subnets.map((s) => sizeOnly(s.cidr) ?? tryPrefix(s.cidr))
  const order = plan.subnets.map((_, i) => i).sort((a, b) => (sizes[a] ?? 99) - (sizes[b] ?? 99) || a - b)
  const placed: PlanSubnet[] = plan.subnets.map((s) => ({ ...s }))
  const working: VnetPlan = { ...plan, subnets: [] }
  for (const i of order) {
    const prefix = sizes[i]
    if (prefix === undefined) continue
    // First fit by address, so the plan reads top to bottom without holes.
    const block = freeBlocks(working)
      .filter((c) => c.prefix <= prefix)
      .sort(compareCidr)[0]
    placed[i]!.cidr = block ? formatCidr({ version: block.version, network: block.network, prefix }) : `/${prefix}`
    working.subnets.push(placed[i]!)
  }
  return { ...plan, subnets: placed }
}

function tryPrefix(text: string): number | undefined {
  try {
    return parseCidrDetailed(text).cidr.prefix
  } catch {
    return undefined
  }
}

/** Places subnets that are still a bare size (like /24) into free space, in list order; placed ones stay put. */
export function placeUnplaced(plan: VnetPlan): VnetPlan {
  const subnets = plan.subnets.map((s) => ({ ...s }))
  subnets.forEach((s, i) => {
    const prefix = sizeOnly(s.cidr)
    if (prefix === undefined) return
    const place = findPlace({ ...plan, subnets }, prefix, i)
    if (place) s.cidr = formatCidr(place)
  })
  return { ...plan, subnets }
}

/** A subnet of this purpose, placed in the first fitting free block (or left as a bare size). */
export function newSubnet(plan: VnetPlan, purposeId: SubnetPurposeId, prefix?: number): PlanSubnet {
  const purpose = purposeById(purposeId)
  const size = prefix ?? purpose.recommendedPrefix ?? (purpose.id === 'workload' ? 24 : purpose.minPrefix)
  let name = purpose.requiredName ?? purpose.defaultName
  if (!purpose.requiredName) {
    const taken = new Set(plan.subnets.map((s) => s.name.toLowerCase()))
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${purpose.defaultName}-${n}`
  }
  const place = findPlace(plan, size)
  return { name, purpose: purpose.id, cidr: place ? formatCidr(place) : `/${size}` }
}

// --- URL form: name, spaces=a,b and subnets=name:cidr[:purpose],... (names can't hold : or ,) ---

export function planToParams(plan: VnetPlan): { name: string; spaces: string; subnets: string } {
  return {
    name: plan.name,
    spaces: plan.spaces.join(','),
    subnets: plan.subnets.map((s) => [s.name, s.cidr, s.purpose === 'workload' ? '' : s.purpose].filter((x, i) => i < 2 || x).join(':')).join(','),
  }
}

export function planFromParams(p: { name: string; spaces: string; subnets: string }): VnetPlan {
  return {
    name: p.name,
    spaces: p.spaces
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    subnets: p.subnets
      .split(',')
      .filter(Boolean)
      .map((part) => {
        const [name = '', cidr = '', purpose = 'workload'] = part.split(':')
        return { name, cidr, purpose: purposeById(purpose).id }
      }),
  }
}

// --- Exports ---

const DELEGATED: Partial<Record<SubnetPurposeId, string>> = {
  'dns-inbound': 'Microsoft.Network/dnsResolvers',
  'dns-outbound': 'Microsoft.Network/dnsResolvers',
}

const placedSubnets = (plan: VnetPlan) => analyzePlan(plan).subnets.filter((s) => s.parsed)

/** A Bicep virtual network with its subnets. */
export function toBicep(plan: VnetPlan): string {
  const subnets = placedSubnets(plan).map((s) => {
    const delegation = DELEGATED[s.purpose]
    const props = delegation
      ? `{\n          addressPrefix: '${formatCidr(s.parsed!)}'\n          delegations: [\n            {\n              name: '${delegation.replace('/', '.')}'\n              properties: { serviceName: '${delegation}' }\n            }\n          ]\n        }`
      : `{ addressPrefix: '${formatCidr(s.parsed!)}' }`
    return `      {\n        name: '${s.name}'\n        properties: ${props}\n      }`
  })
  return `param location string = resourceGroup().location

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${plan.name}'
  location: location
  properties: {
    addressSpace: {
      addressPrefixes: [
${plan.spaces.map((s) => `        '${s}'`).join('\n')}
      ]
    }
    subnets: [
${subnets.join('\n')}
    ]
  }
}
`
}

/** Azure CLI commands that build the same network. */
export function toAzureCli(plan: VnetPlan): string {
  const lines = ['RG=my-resource-group', '', `az network vnet create --resource-group "$RG" --name ${plan.name} --address-prefixes ${plan.spaces.join(' ')}`]
  for (const s of placedSubnets(plan)) {
    const delegation = DELEGATED[s.purpose]
    lines.push(
      `az network vnet subnet create --resource-group "$RG" --vnet-name ${plan.name} --name ${s.name} --address-prefixes ${formatCidr(s.parsed!)}${delegation ? ` --delegations ${delegation}` : ''}`,
    )
  }
  return `${lines.join('\n')}\n`
}
