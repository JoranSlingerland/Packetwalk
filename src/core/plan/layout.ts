/**
 * Works out where everything in a plan goes, and checks it.
 *
 * Placement keeps what's there: addresses written in the plan stay put, and
 * lines with only a size or a host count are placed in line order, each in
 * the best free block left. Adding a line never moves the lines above it.
 */
import { classifyIp } from '../ip/classify'
import { compareCidr, containsCidr, firstAddress, formatCidr, overlaps, sizeOf, type Cidr } from '../ip/cidr'
import { bitsOf } from '../ip/address'
import { subtract } from '../ip/range'
import { prefixForHosts, splitByPrefix, splitIntoCount, usableHosts, type ReservationMode } from '../ip/split'
import { AZURE_IPV4_MAX_PREFIX, AZURE_IPV4_MIN_PREFIX, purposeForName, type SubnetPurposeId } from '../azure/subnet-rules'
import { analyzePlan, type Issue, type Severity, type VnetPlan } from '../azure/vnet-plan'
import { parsePlan, type NetworkRole, type PlanDoc } from './parse'

/** Generic: classic network and broadcast addresses, IPv4 and IPv6. Azure: five reserved per subnet and Azure's rules. */
export type PlanRules = 'generic' | 'azure'

export interface PlacedSubnet {
  line: number
  name: string
  /** True when the plan gave no address and the planner chose one. */
  auto: boolean
  /** Hosts asked for, when given as a host count. */
  hosts?: bigint
  prefix?: number
  cidr?: Cidr
  usable?: bigint
  purpose: SubnetPurposeId
  issues: Issue[]
}

export interface PlacedSplit {
  line: number
  prefix: number
  total: bigint
  /** The first subnets, up to a limit. */
  subnets: Cidr[]
  usable: bigint
}

export interface PlacedNetwork {
  line: number
  role: NetworkRole
  name: string
  /** True when its address came from the supernet. */
  auto: boolean
  spaces: Cidr[]
  subnets: PlacedSubnet[]
  split?: PlacedSplit
  /** Unused blocks across its spaces, in address order. */
  free: Cidr[]
  size: bigint
  used: bigint
  issues: Issue[]
}

export interface LineIssue extends Issue {
  /** 0-based line, when the issue belongs to one. */
  line?: number
}

export interface PlanLayout {
  rules: PlanRules
  doc: PlanDoc
  supernet?: Cidr
  avoid: Cidr[]
  networks: PlacedNetwork[]
  /** Supernet space not in a network or an avoided range. */
  free: Cidr[]
  /** Plan-wide issues (not tied to a network or subnet). */
  issues: LineIssue[]
  /** Every issue in the plan, with its line, in line order. */
  allIssues: LineIssue[]
  errors: number
  warnings: number
}

const SPLIT_LIST_LIMIT = 256

const err = (message: string): Issue => ({ severity: 'error', message })
const warn = (message: string): Issue => ({ severity: 'warning', message })
const info = (message: string): Issue => ({ severity: 'info', message })

const isPrivate = (c: Cidr) => {
  const category = classifyIp(firstAddress(c)).category
  return category === 'private' || category === 'shared'
}

/** Best fit: the smallest free block that holds a /prefix, then the lowest address. */
function bestFit(free: Cidr[], prefix: number): Cidr | undefined {
  const block = free.filter((c) => c.prefix <= prefix).sort((a, b) => b.prefix - a.prefix || compareCidr(a, b))[0]
  return block && { version: block.version, network: block.network, prefix }
}

/** First fit by address, so networks read top to bottom. */
function firstFit(free: Cidr[], prefix: number): Cidr | undefined {
  const block = [...free].sort(compareCidr).find((c) => c.prefix <= prefix)
  return block && { version: block.version, network: block.network, prefix }
}

function defaultNetworkName(role: NetworkRole, n: number) {
  return role === 'hub' ? 'vnet-hub' : role === 'spoke' ? `vnet-spoke-${n}` : `vnet-${n}`
}

/** Reads and lays out a plan. */
export function layoutPlan(text: string, rules: PlanRules): PlanLayout {
  return layoutDoc(parsePlan(text), rules)
}

export function layoutDoc(doc: PlanDoc, rules: PlanRules): PlanLayout {
  const azure = rules === 'azure'
  const mode: ReservationMode = azure ? 'azure' : 'classic'
  const issues: LineIssue[] = []

  // --- Supernet and avoided ranges ---
  const supernet = doc.supernet?.cidr
  if (supernet && !isPrivate(supernet)) issues.push({ ...warn('The supernet is not a private range'), line: doc.supernet!.line })
  const avoid = doc.avoid.map((a) => a.cidr)
  for (const a of doc.avoid)
    if (supernet && overlaps(a.cidr, supernet)) issues.push({ ...info(`${formatCidr(a.cidr)} is inside the supernet; nothing is placed on it`), line: a.line })

  // --- Networks: written addresses first, then sizes from the supernet in line order ---
  const names = new Map<string, number>()
  let counter = 0
  const networks: PlacedNetwork[] = doc.networks.map((n) => {
    counter++
    const name = n.name ?? defaultNetworkName(n.role, counter)
    const key = name.toLowerCase()
    names.set(key, (names.get(key) ?? 0) + 1)
    return { line: n.line, role: n.role, name, auto: n.size !== undefined, spaces: [...n.spaces], subnets: [], free: [], size: 0n, used: 0n, issues: [] }
  })

  let supernetFree = supernet ? subtract([supernet], avoid) : []
  networks.forEach((net) => (supernetFree = subtract(supernetFree, net.spaces)))
  doc.networks.forEach((spec, i) => {
    const net = networks[i]!
    if (spec.size === undefined) return
    if (!supernet) {
      net.issues.push(err(`A /${spec.size} is taken from the supernet: add a line like "supernet 10.20.0.0/16", or give this network its addresses`))
      return
    }
    if (spec.size < supernet.prefix || spec.size > bitsOf(supernet.version)) {
      net.issues.push(err(`A /${spec.size} doesn't fit in the supernet /${supernet.prefix}`))
      return
    }
    const place = firstFit(supernetFree, spec.size)
    if (!place) {
      net.issues.push(err(`No room left in the supernet for a /${spec.size}`))
      return
    }
    net.spaces = [place]
    supernetFree = subtract(supernetFree, [place])
  })

  // Network-level checks.
  const hubs = networks.filter((n) => n.role === 'hub')
  for (const net of networks) {
    if ((names.get(net.name.toLowerCase()) ?? 0) > 1) net.issues.push(err(`The name ${net.name} is used twice`))
    if (net.role === 'hub' && hubs.length > 1 && hubs[0] !== net) net.issues.push(err(`There is already a hub: ${hubs[0]!.name}`))
    if (!net.spaces.length && !doc.networks.find((d) => d.line === net.line)?.size)
      net.issues.push(err(`Add an address space, e.g. ${net.role === 'network' ? '10.0.0.0/24' : `${net.role} ${net.name} 10.0.0.0/16`}`))
    for (const s of net.spaces) {
      if (supernet && !net.auto && !containsCidr(supernet, s)) net.issues.push(warn(`${formatCidr(s)} is outside the supernet`))
      for (const a of doc.avoid) if (overlaps(s, a.cidr)) net.issues.push(err(`${formatCidr(s)} overlaps ${formatCidr(a.cidr)}, which is kept free`))
      if (!azure && !isPrivate(s) && s.version === 4) net.issues.push(info(`${formatCidr(s)} is not a private range`))
    }
    if (azure && net.auto && net.spaces[0]) {
      const p = net.spaces[0].prefix
      if (p > AZURE_IPV4_MIN_PREFIX || p < AZURE_IPV4_MAX_PREFIX) net.issues.push(err(`A VNet is /${AZURE_IPV4_MAX_PREFIX} to /${AZURE_IPV4_MIN_PREFIX}`))
    }
  }
  for (const a of networks)
    for (const b of networks)
      if (a !== b && a.line < b.line)
        for (const sa of a.spaces)
          for (const sb of b.spaces) if (overlaps(sa, sb)) b.issues.push(err(`${formatCidr(sb)} overlaps ${a.name} (${formatCidr(sa)})`))

  // --- Subnets in each network ---
  doc.networks.forEach((spec, i) => {
    const net = networks[i]!
    const mixed = new Set(net.spaces.map((s) => s.version)).size > 1

    if (spec.split) {
      if (spec.subnets.length) net.issues.push(err(`A split network has no other subnets (line ${spec.split.line + 1}); give them a network of their own`))
      else if (net.spaces.length !== 1) net.issues.push(err('Split works on a network with one address space'))
      else {
        const space = net.spaces[0]!
        try {
          const by = spec.split.by
          const r = by.kind === 'prefix' ? splitByPrefix(space, by.prefix, SPLIT_LIST_LIMIT) : splitIntoCount(space, by.count, SPLIT_LIST_LIMIT)
          net.split = { line: spec.split.line, prefix: r.newPrefix, total: r.total, subnets: r.subnets, usable: usableHosts(space.version, r.newPrefix, mode) }
        } catch (e) {
          net.issues.push(err((e as Error).message))
        }
      }
    }

    // Written addresses first, then the rest in line order.
    let free = subtract(net.spaces, [])
    const placed: PlacedSubnet[] = spec.subnets.map((s, n) => ({
      line: s.line,
      name: s.name ?? `subnet-${n + 1}`,
      auto: s.size.kind !== 'address',
      hosts: s.size.kind === 'hosts' ? s.size.hosts : undefined,
      purpose: s.purpose ?? (azure ? (purposeForName(s.name ?? '')?.id ?? 'workload') : 'workload'),
      issues: [],
    }))
    spec.subnets.forEach((s, n) => {
      if (s.size.kind !== 'address') return
      placed[n]!.cidr = s.size.cidr
      placed[n]!.prefix = s.size.cidr.prefix
      free = subtract(free, [s.size.cidr])
    })
    const version = net.spaces[0]?.version ?? 4
    spec.subnets.forEach((s, n) => {
      const p = placed[n]!
      if (s.size.kind === 'address') return
      if (s.size.kind === 'hosts') {
        const prefix = prefixForHosts(version, s.size.hosts, mode)
        if (prefix === undefined) {
          p.issues.push(err(`${s.size.hosts.toLocaleString('en-US')} hosts is more than any subnet holds`))
          return
        }
        p.prefix = prefix
      } else p.prefix = s.size.prefix
      if (p.prefix > bitsOf(version)) {
        p.issues.push(err(`/${p.prefix} is not an IPv${version} prefix`))
        p.prefix = undefined
        return
      }
      if (!net.spaces.length) return // the network's own issue says why
      const place = bestFit(free, p.prefix)
      if (place) {
        p.cidr = place
        free = subtract(free, [place])
      } else if (!azure) p.issues.push(err(`No room left for a /${p.prefix}`))
    })
    for (const p of placed) if (p.cidr && p.prefix !== undefined) p.usable = usableHosts(p.cidr.version, p.prefix, mode)

    if (azure) {
      // Azure's rules, as the VNet planner always checked them.
      const plan: VnetPlan = {
        name: net.name,
        spaces: net.spaces.map(formatCidr),
        subnets: placed.map((p) => ({ name: p.name, cidr: p.cidr ? formatCidr(p.cidr) : p.prefix !== undefined ? `/${p.prefix}` : '', purpose: p.purpose })),
      }
      const a = analyzePlan(plan)
      if (net.spaces.length) for (const sp of a.spaces) net.issues.push(...sp.issues.map((x) => ({ ...x, message: `${sp.text}: ${x.message}` })))
      a.subnets.forEach((s, n) => {
        const p = placed[n]!
        if (p.prefix === undefined) return // already says why
        if (!net.spaces.length) return
        p.issues.push(...s.issues)
      })
    } else {
      const seen = new Map<string, number>()
      for (const p of placed) seen.set(p.name.toLowerCase(), (seen.get(p.name.toLowerCase()) ?? 0) + 1)
      for (const p of placed) {
        if ((seen.get(p.name.toLowerCase()) ?? 0) > 1) p.issues.push(warn(`The name ${p.name} is used twice`))
        if (!p.cidr || p.auto) continue
        if (!net.spaces.some((sp) => containsCidr(sp, p.cidr!))) p.issues.push(err(`Outside ${net.name}'s address space`))
        for (const q of placed)
          if (q !== p && q.cidr && overlaps(p.cidr, q.cidr) && (q.auto || q.line < p.line)) p.issues.push(err(`Overlaps ${q.name} (${formatCidr(q.cidr)})`))
      }
      if (mixed) net.issues.push(info('This network mixes IPv4 and IPv6 spaces; sizes from host counts use the first one'))
    }

    net.subnets = placed
    const taken = net.split ? net.spaces : placed.flatMap((p) => (p.cidr ? [p.cidr] : []))
    net.free = subtract(net.spaces, taken).sort(compareCidr)
    net.size = net.spaces.reduce((n, s) => n + sizeOf(s), 0n)
    net.used = net.size - net.free.reduce((n, c) => n + sizeOf(c), 0n)
  })

  const allIssues: LineIssue[] = [
    ...doc.lines.flatMap((l) => (l.error ? [{ ...err(l.error), line: l.line }] : [])),
    ...issues,
    ...networks.flatMap((n) => [...n.issues.map((x) => ({ ...x, line: n.line })), ...n.subnets.flatMap((s) => s.issues.map((x) => ({ ...x, line: s.line })))]),
  ].sort((a, b) => (a.line ?? -1) - (b.line ?? -1))
  const count = (s: Severity) => allIssues.filter((x) => x.severity === s).length

  return {
    rules,
    doc,
    supernet,
    avoid,
    networks,
    free: supernetFree.sort(compareCidr),
    issues,
    allIssues,
    errors: count('error'),
    warnings: count('warning'),
  }
}
