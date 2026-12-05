import { classifyIp, formatIp, tryParseIp } from '../../src/core/ip'
import type { CallRecord, ProviderId } from '../../src/core/online/api'
import { Resolver, type DelegationCache } from '../dns/resolver'
import { resolverCalls } from '../dns/trace'
import type { DnsTransport } from '../dns/transport'

export class TargetError extends Error {}

export interface ResolvedTarget {
  /** The public address to connect to. */
  address: string
  /** The name asked for, when it was a name. */
  name?: string
  calls: CallRecord[]
}

const isPublic = (ip: string) => {
  const addr = tryParseIp(ip)
  return !!addr && classifyIp(addr).category === 'public'
}

/**
 * The address to connect to for a host name or address. Names go through the
 * recorded resolver, and only a public answer is used: a name pointing at a
 * private or local address is refused, so the server can't be aimed inward.
 * Callers connect to the returned address, never to the name again.
 */
export async function resolveTarget(host: string, provider: ProviderId, deps: { transport: DnsTransport; cache: DelegationCache }): Promise<ResolvedTarget> {
  const addr = tryParseIp(host)
  if (addr) {
    if (classifyIp(addr).category !== 'public') throw new TargetError('Only public addresses can be checked')
    return { address: formatIp(addr), calls: [] }
  }
  const resolver = new Resolver(deps.transport, deps.cache, { timeMs: 8_000 })
  let answers: string[] = []
  for (const type of ['A', 'AAAA']) {
    const r = await resolver.resolve(host, type)
    if (r.status === 'nxdomain') throw new TargetError(`${host} does not exist in DNS`)
    answers = r.answers.filter((a) => a.type === type).map((a) => a.data)
    if (answers.length > 0) break
  }
  const calls = resolverCalls(resolver, provider)
  if (answers.length === 0) throw Object.assign(new TargetError(`${host} has no address in DNS`), { calls })
  const address = answers.find(isPublic)
  if (!address)
    throw Object.assign(new TargetError(`${host} only points at private or reserved addresses, which can't be checked from the internet`), { calls })
  return { address, name: host, calls }
}
