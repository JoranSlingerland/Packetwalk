import { connect, type DetailedPeerCertificate, type TLSSocket } from 'node:tls'
import type { CallRecord, TlsResponse } from '../../src/core/online/api'
import { toPem } from '../../src/core/cert/pem'
import type { DelegationCache } from '../dns/resolver'
import type { DnsTransport } from '../dns/transport'
import { resolveTarget, TargetError, type ResolvedTarget } from '../net/target'

const TIMEOUT_MS = 8_000
const MAX_CHAIN = 10

export interface TlsDeps {
  transport: DnsTransport
  cache: DelegationCache
}

/** Leaf first; stops at a self-signed certificate or a repeat. */
function chainOf(leaf: DetailedPeerCertificate): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (let c: DetailedPeerCertificate | undefined = leaf; c?.raw && out.length < MAX_CHAIN; c = c.issuerCertificate) {
    if (seen.has(c.fingerprint256)) break
    seen.add(c.fingerprint256)
    out.push(toPem('CERTIFICATE', new Uint8Array(c.raw)))
  }
  return out
}

const reason = (e: NodeJS.ErrnoException) =>
  e.code === 'ECONNREFUSED'
    ? 'Connection refused: nothing listens on that port'
    : e.code === 'ECONNRESET'
      ? 'The server closed the connection during the handshake'
      : e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH'
        ? 'No route to that address from the lookup server'
        : e.message

/**
 * Connects, completes a TLS handshake and reads the certificates the server
 * sends, like openssl s_client. Nothing is sent after the handshake.
 */
export async function fetchCertificate(host: string, port: number, deps: TlsDeps): Promise<TlsResponse> {
  const started = performance.now()
  const ms = () => Math.round(performance.now() - started)
  const base = { host, port, chain: [] as string[] }
  let target
  try {
    target = await resolveTarget(host, 'tls', deps)
  } catch (e) {
    if (!(e instanceof TargetError)) throw e
    return { ...base, status: 'error', error: e.message, ms: ms(), calls: (e as TargetError & { calls?: CallRecord[] }).calls ?? [] }
  }

  return handshake(target, port, host, started)
}

/** The handshake itself, to an address already checked by resolveTarget. */
export function handshake(target: ResolvedTarget, port: number, host = target.name ?? target.address, started = performance.now()): Promise<TlsResponse> {
  const ms = () => Math.round(performance.now() - started)
  const sni = target.name
  const handshakeStart = performance.now()
  const record = (ok: boolean, detail?: string): CallRecord => ({
    provider: 'tls',
    host: target.address,
    hostName: sni,
    protocol: 'tls',
    sent: `TLS handshake on port ${port}${sni ? `, SNI ${sni}` : ''}`,
    ok,
    ms: Math.round(performance.now() - handshakeStart),
    detail,
  })

  return new Promise<TlsResponse>((resolve) => {
    let done = false
    let socket: TLSSocket
    const finish = (r: Omit<TlsResponse, 'host' | 'port' | 'ms' | 'calls' | 'address'>, call: CallRecord) => {
      if (done) return
      done = true
      socket.destroy()
      resolve({ host, port, address: target.address, ...r, ms: ms(), calls: [...target.calls, call] })
    }
    socket = connect({
      host: target.address,
      port,
      servername: sni,
      // Read whatever is served, also when it's broken: the page shows what's wrong.
      rejectUnauthorized: false,
      ALPNProtocols: ['h2', 'http/1.1'],
      timeout: TIMEOUT_MS,
    })
    socket.once('secureConnect', () => {
      const chain = chainOf(socket.getPeerCertificate(true))
      const trustError = socket.authorizationError
        ? String((socket.authorizationError as Error & { code?: string }).code ?? socket.authorizationError)
        : undefined
      finish(
        {
          status: 'ok',
          protocol: socket.getProtocol() ?? undefined,
          cipher: socket.getCipher()?.name,
          alpn: socket.alpnProtocol || undefined,
          trusted: socket.authorized,
          trustError,
          chain,
        },
        record(true, `${socket.getProtocol() ?? 'TLS'}, ${chain.length} certificate${chain.length === 1 ? '' : 's'}`),
      )
    })
    socket.once('timeout', () =>
      finish({ status: 'error', error: `No TLS answer within ${TIMEOUT_MS / 1000} s (filtered port, or not TLS)`, chain: [] }, record(false, 'timed out')),
    )
    socket.once('error', (e: NodeJS.ErrnoException) => {
      const message = reason(e)
      finish({ status: 'error', error: message, chain: [] }, record(false, message))
    })
  })
}
