import { connect, type ConnectionOptions } from 'node:tls'
import type { CallRecord, TlsProbeResponse, TlsProbeResult } from '../../src/core/online/api'
import { resolveTarget, TargetError, type ResolvedTarget } from '../net/target'
import type { TlsDeps } from './certificate'
import { probeQuic } from './quic'

const TIMEOUT_MS = 6_000
export const PROBE_VERSIONS = ['TLSv1', 'TLSv1.1', 'TLSv1.2', 'TLSv1.3'] as const
export const PROBE_ALPN = ['h2', 'http/1.1'] as const

/**
 * Old versions need OpenSSL's security level lowered (they sign with SHA-1),
 * or this client couldn't even offer them. It only affects these test
 * handshakes, which send nothing after the handshake.
 */
const LEGACY_CIPHERS = 'DEFAULT:@SECLEVEL=0'

/** What a failed handshake means: the server turned it down, or something else went wrong. */
export function refusal(code: string | undefined, message: string): { state: TlsProbeResult['state']; detail: string } {
  if (code === 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION') return { state: 'refused', detail: 'The server sent a "protocol version" alert' }
  if (code === 'ERR_SSL_UNSUPPORTED_PROTOCOL' || code === 'ERR_SSL_WRONG_SSL_VERSION')
    return { state: 'refused', detail: 'The server answered with a different TLS version' }
  if (code === 'ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL') return { state: 'refused', detail: 'The server sent a "no application protocol" alert' }
  if (code?.startsWith('ERR_SSL_') && /ALERT_HANDSHAKE_FAILURE/.test(code)) return { state: 'refused', detail: 'The server sent a "handshake failure" alert' }
  if (code === 'ECONNRESET') return { state: 'refused', detail: 'The server closed the connection during the handshake' }
  if (code === 'ECONNREFUSED') return { state: 'error', detail: 'Connection refused: nothing listens on that port' }
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return { state: 'error', detail: 'No route to that address from the lookup server' }
  return { state: 'error', detail: message }
}

interface Attempt {
  label: string
  options: ConnectionOptions
}

function attempt(target: ResolvedTarget, port: number, a: Attempt): Promise<{ result: Omit<TlsProbeResult, 'name'>; call: CallRecord; alpn?: string }> {
  const started = performance.now()
  const sni = target.name
  return new Promise((resolve) => {
    let done = false
    const socket = connect({ host: target.address, port, servername: sni, rejectUnauthorized: false, timeout: TIMEOUT_MS, ...a.options })
    const finish = (result: Omit<TlsProbeResult, 'name' | 'ms'>, alpn?: string) => {
      if (done) return
      done = true
      socket.destroy()
      const ms = Math.round(performance.now() - started)
      resolve({
        result: { ...result, ms },
        alpn,
        call: {
          provider: 'tls',
          host: target.address,
          hostName: sni,
          protocol: 'tls',
          sent: `TLS handshake on port ${port}, ${a.label}`,
          ok: result.state !== 'error' && result.state !== 'no-answer',
          ms,
          detail: result.state === 'accepted' ? [result.protocol, result.cipher].filter(Boolean).join(', ') : result.detail,
        },
      })
    }
    socket.once('secureConnect', () =>
      finish({ state: 'accepted', protocol: socket.getProtocol() ?? undefined, cipher: socket.getCipher()?.name }, socket.alpnProtocol || undefined),
    )
    socket.once('timeout', () => finish({ state: 'no-answer', detail: `No answer within ${TIMEOUT_MS / 1000} s` }))
    socket.once('error', (e: NodeJS.ErrnoException) => finish(refusal(e.code, e.message)))
  })
}

/**
 * One handshake per TLS version, each offering only that version, and one
 * per ALPN protocol, each offering only that protocol (and any version).
 * Plus a QUIC check on the same UDP port, for HTTP/3. All run at once;
 * nothing is sent after a handshake.
 */
export async function probeTls(host: string, port: number, deps: TlsDeps): Promise<TlsProbeResponse> {
  const started = performance.now()
  const ms = () => Math.round(performance.now() - started)
  let target: ResolvedTarget
  try {
    target = await resolveTarget(host, 'tls', deps)
  } catch (e) {
    if (!(e instanceof TargetError)) throw e
    return { host, port, status: 'error', error: e.message, versions: [], alpn: [], ms: ms(), calls: (e as TargetError & { calls?: CallRecord[] }).calls ?? [] }
  }
  return probeTarget(target, port, host, started)
}

/** The handshakes themselves, to an address already checked by resolveTarget. */
export async function probeTarget(
  target: ResolvedTarget,
  port: number,
  host = target.name ?? target.address,
  started = performance.now(),
): Promise<TlsProbeResponse> {
  const ms = () => Math.round(performance.now() - started)
  const legacy = (v: string) => v === 'TLSv1' || v === 'TLSv1.1'
  const [versions, alpn, http3] = await Promise.all([
    Promise.all(
      PROBE_VERSIONS.map((v) =>
        attempt(target, port, { label: `${v} only`, options: { minVersion: v, maxVersion: v, ...(legacy(v) && { ciphers: LEGACY_CIPHERS }) } }),
      ),
    ),
    Promise.all(
      PROBE_ALPN.map((p) => attempt(target, port, { label: `ALPN ${p} only`, options: { minVersion: 'TLSv1', ALPNProtocols: [p], ciphers: LEGACY_CIPHERS } })),
    ),
    probeQuic(target, port),
  ])
  const calls = [...target.calls, ...versions.map((v) => v.call), ...alpn.map((a) => a.call), http3.call]
  const all = [...versions, ...alpn]
  // Every handshake failed the same way before TLS started: report it once, as for the certificate.
  if (all.every((x) => x.result.state === 'error'))
    return { host, port, address: target.address, status: 'error', error: all[0]!.result.detail, versions: [], alpn: [], ms: ms(), calls }
  return {
    host,
    port,
    address: target.address,
    status: 'ok',
    versions: versions.map((v, i) => ({ name: PROBE_VERSIONS[i]!, ...v.result })),
    // A handshake can succeed while the server ignores ALPN or picks nothing: that protocol isn't on offer.
    alpn: alpn.map((a, i) => {
      const name = PROBE_ALPN[i]!
      if (a.result.state !== 'accepted') return { name, ...a.result }
      return a.alpn === name
        ? { name, ...a.result }
        : {
            name,
            state: 'refused' as const,
            protocol: a.result.protocol,
            detail: 'The handshake worked, but the server agreed no application protocol',
            ms: a.result.ms,
          }
    }),
    http3: http3.result,
    ms: ms(),
    calls,
  }
}
