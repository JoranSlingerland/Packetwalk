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

/** Checks a VNet against Azure's rules (the Network planner runs it on each network with Azure rules on) and works out where every address goes. */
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
