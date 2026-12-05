import { Socket } from 'node:net'
import type { CallRecord, PortCheckResponse, PortResult } from '../../src/core/online/api'
import type { DelegationCache } from '../dns/resolver'
import type { DnsTransport } from '../dns/transport'
import { resolveTarget, TargetError, type ResolvedTarget } from '../net/target'

export const PORT_TIMEOUT_MS = 3_000

/** One TCP connection attempt, closed again at once; nothing is sent. */
export function probe(address: string, port: number, timeoutMs = PORT_TIMEOUT_MS): Promise<PortResult> {
  const started = performance.now()
  return new Promise((resolve) => {
    const socket = new Socket()
    let done = false
    const finish = (state: PortResult['state'], detail?: string) => {
      if (done) return
      done = true
      socket.destroy()
      resolve({ port, state, ms: Math.round(performance.now() - started), detail })
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish('open'))
    socket.once('timeout', () => finish('filtered', `No answer within ${timeoutMs / 1000} s`))
    socket.once('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'ECONNREFUSED') finish('closed', 'Connection refused')
      else if (e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH') finish('error', 'No route to that address from the lookup server')
      else finish('error', e.message)
    })
    socket.connect({ host: address, port })
  })
}

const STATE_TEXT: Record<PortResult['state'], string> = { open: 'open', closed: 'closed', filtered: 'filtered', error: 'error' }

/** Tries the ports at an address already checked by resolveTarget, all at once. */
export async function probeAll(
  target: ResolvedTarget,
  ports: number[],
  host = target.name ?? target.address,
  started = performance.now(),
): Promise<PortCheckResponse> {
  const results = await Promise.all(ports.map((p) => probe(target.address, p)))
  const calls: CallRecord[] = results.map((r) => ({
    provider: 'ports',
    host: target.address,
    hostName: target.name,
    protocol: 'tcp',
    sent: `TCP connect to port ${r.port}`,
    ok: r.state !== 'error',
    ms: r.ms,
    detail: r.detail ? `${STATE_TEXT[r.state]}: ${r.detail}` : STATE_TEXT[r.state],
  }))
  return { host, address: target.address, status: 'ok', ports: results, ms: Math.round(performance.now() - started), calls: [...target.calls, ...calls] }
}

export interface PortCheckDeps {
  transport: DnsTransport
  cache: DelegationCache
  /** Whether this address may be checked again now (a per-target rate limit). */
  allow?: (address: string) => boolean
}

export async function checkPorts(host: string, ports: number[], deps: PortCheckDeps): Promise<PortCheckResponse> {
  const started = performance.now()
  try {
    const target = await resolveTarget(host, 'ports', deps)
    if (deps.allow && !deps.allow(target.address))
      throw Object.assign(new TargetError(`${target.address} was checked several times in the last minute; wait a minute`), { calls: target.calls })
    return await probeAll(target, ports, host, started)
  } catch (e) {
    if (!(e instanceof TargetError)) throw e
    return {
      host,
      status: 'error',
      error: e.message,
      ports: [],
      ms: Math.round(performance.now() - started),
      calls: (e as TargetError & { calls?: CallRecord[] }).calls ?? [],
    }
  }
}
