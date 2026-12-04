import { toReverseDns, tryParseIp } from '../../src/core/ip'
import { DNS_TYPES, type CallRecord, type DnsType, type ProviderId, type TraceResponse, type TraceStep } from '../../src/core/online/api'
import { displayName } from './format'
import { DelegationCache, normalizeName, Resolver } from './resolver'
import type { DnsTransport } from './transport'

export class InputError extends Error {}

const LABEL = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/

/** A host name we are willing to look up; an IP address becomes its PTR name. */
export function parseQuestion(rawName: unknown, rawType: unknown): { name: string; type: DnsType } {
  if (typeof rawName !== 'string' || typeof rawType !== 'string') throw new InputError('Expected a name and a record type')
  const type = rawType.toUpperCase() as DnsType
  if (!DNS_TYPES.includes(type)) throw new InputError(`Unsupported record type ${rawType}`)
  const addr = tryParseIp(rawName.trim())
  if (addr) return { name: toReverseDns(addr), type: 'PTR' }
  const name = normalizeName(rawName)
  if (name.length === 0 || name.length > 253) throw new InputError('A name is 1 to 253 characters long')
  const bad = name.split('.').find((l) => !LABEL.test(l))
  if (bad !== undefined) throw new InputError(`"${bad}" is not a valid DNS label`)
  return { name, type }
}

export function stepsToCalls(steps: TraceStep[], provider: ProviderId = 'dns'): CallRecord[] {
  return steps.map((s) => ({
    provider,
    host: s.server.ip,
    hostName: s.server.name ? displayName(s.server.name) : undefined,
    protocol: s.protocol === 'tcp' ? 'dns-tcp' : 'dns-udp',
    sent: `${s.question.name} ${s.question.type}`,
    ok: s.outcome !== 'error',
    ms: s.ms,
    detail: s.error,
  }))
}

/** Resolve from the root every time, so the whole chain is shown. */
export async function trace(transport: DnsTransport, name: string, type: DnsType): Promise<TraceResponse> {
  const started = performance.now()
  const resolver = new Resolver(transport, new DelegationCache())
  const r = await resolver.resolve(name, type)
  return {
    question: { name: displayName(name), type },
    status: r.status,
    error: r.error,
    chain: r.chain,
    answers: r.answers,
    steps: resolver.steps,
    ms: Math.round(performance.now() - started),
    calls: stepsToCalls(resolver.steps),
  }
}
