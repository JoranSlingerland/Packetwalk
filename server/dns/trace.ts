import type { CallRecord, DnsType, ProviderId, TraceResponse, TraceStep } from '../../src/core/online/api'
import { displayName } from './format'
import { DelegationCache, Resolver } from './resolver'
import type { DnsTransport } from './transport'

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

/** The resolver's queries, preceded by a note for each level it skipped thanks to the shared cache. */
export function resolverCalls(resolver: Resolver, provider: ProviderId): CallRecord[] {
  const cached = resolver.cachedZones.map((zone): CallRecord => ({
    provider,
    host: 'local',
    hostName: 'Lookup server memory',
    protocol: 'local',
    sent: `Name servers for ${displayName(zone)}`,
    ok: true,
    ms: 0,
    cached: true,
    detail: 'Known from an earlier lookup, so the root and upper levels were skipped',
  }))
  return [...cached, ...stepsToCalls(resolver.steps, provider)]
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
