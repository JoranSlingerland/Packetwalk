// The contract between the web app and the optional lookup server (server/).
// Both sides import this file, so the disclosure the user reads before a
// lookup and the calls the server makes come from one list.

import type { CloudMatch } from '../cloud/match'
import type { CloudId, CloudRangeFile, RangeFeed } from '../cloud/feeds'

export type ProviderId = 'dns' | 'geo' | 'cloud' | 'bgp' | 'rdap' | 'ptr' | 'dnsbl' | 'abuseipdb' | 'tls' | 'ports' | 'releases'

export interface ProviderInfo {
  id: ProviderId
  name: string
  /** What leaves the Packetwalk server. */
  sends: string
  /** Who receives it. */
  to: string
  /** Shown with the result, e.g. a licence attribution. */
  attribution?: { text: string; href: string }
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  dns: {
    id: 'dns',
    name: 'DNS resolution trace',
    sends: 'The name you enter, and the names it points to',
    to: 'Root, top-level-domain and authoritative name servers on the internet, asked directly over DNS (UDP or TCP port 53)',
  },
  geo: {
    id: 'geo',
    name: 'Location and network (ASN)',
    sends: 'Nothing leaves the server',
    to: 'A DB-IP Lite database stored on the Packetwalk server',
    attribution: { text: 'IP geolocation by DB-IP (CC BY 4.0)', href: 'https://db-ip.com' },
  },
  cloud: {
    id: 'cloud',
    name: 'Cloud provider ranges',
    sends: 'Nothing about the address: the server downloads the published range lists (cached for a few hours) and checks the address itself',
    to: 'Microsoft Download Center (Azure service tags), ip-ranges.amazonaws.com (AWS) and www.gstatic.com (Google)',
  },
  bgp: {
    id: 'bgp',
    name: 'Routing (BGP and RPKI)',
    sends: 'The IP address, then the origin AS numbers and the announced prefix it finds (for their holders, RPKI validity, visibility and routing history)',
    to: 'stat.ripe.net (RIPEstat, run by RIPE NCC), which answers from its BGP route collectors and RPKI validator',
  },
  rdap: {
    id: 'rdap',
    name: 'Registration (RDAP)',
    sends: 'The IP address',
    to: 'rdap.org, which forwards to the regional internet registry that holds the address (ARIN, RIPE NCC, APNIC, LACNIC or AFRINIC)',
  },
  ptr: {
    id: 'ptr',
    name: 'Reverse DNS',
    sends: 'The IP address, written as a PTR name',
    to: 'The name servers for in-addr.arpa or ip6.arpa, then those of the network that owns the address',
  },
  dnsbl: {
    id: 'dnsbl',
    name: 'Blocklists (DNSBL)',
    sends: 'The IP address, written as a DNS name',
    to: 'The name servers of Spamhaus ZEN and SpamCop',
  },
  abuseipdb: {
    id: 'abuseipdb',
    name: 'AbuseIPDB',
    sends: "The IP address, with this server's API key",
    to: 'api.abuseipdb.com',
  },
  tls: {
    id: 'tls',
    name: 'Live certificate',
    sends:
      'A TLS handshake to the host and port you enter (with the host name as SNI), after a DNS lookup of the name; to test versions and ALPN, six more: one per TLS version and one per protocol. No HTTP request is made',
    to: 'That host, plus the name servers needed to find its address',
  },
  ports: {
    id: 'ports',
    name: 'Port check',
    sends: 'A TCP connection attempt to each port you list (closed again at once; no data is sent), after a DNS lookup of the name',
    to: 'That host, plus the name servers needed to find its address',
  },
  releases: {
    id: 'releases',
    name: 'New release check',
    sends:
      'Nothing about you or your lookups: the server asks for the latest Packetwalk release, at most every 6 hours, so the page can say when this deployment is behind',
    to: 'api.github.com (GitHub)',
  },
}

/** Every provider, in display order. */
export const ALL_PROVIDERS: ProviderId[] = ['dns', 'geo', 'cloud', 'bgp', 'ptr', 'rdap', 'dnsbl', 'abuseipdb', 'tls', 'ports', 'releases']

/** The lookups the IP endpoint can run, in display order. */
export const IP_PROVIDERS: ProviderId[] = ['geo', 'cloud', 'bgp', 'ptr', 'rdap', 'dnsbl', 'abuseipdb']

export interface ProviderStatus {
  id: ProviderId
  enabled: boolean
  /** Why it is off, e.g. "No ABUSEIPDB_API_KEY set". */
  reason?: string
  /** For a local database: its edition, e.g. "2026-12". */
  version?: string
  /** Data the server holds for this lookup, with its version and when it was downloaded. */
  sources?: { name: string; version?: string; published?: string; fetched?: string; error?: string }[]
  /** How long the server keeps downloaded data before fetching it again. */
  ttlHours?: number
  /** Zones whose name servers the server remembers, so lookups can skip the root. */
  cachedZones?: number
}

export interface StatusResponse {
  providers: ProviderStatus[]
  /** Set when this server needs sign-in: the signed-in account's email. */
  user?: string
}

/** One outbound call the server made, so the page can show what went where. */
export interface CallRecord {
  provider: ProviderId
  /** Host name or address contacted; "local" for the on-server database. */
  host: string
  /** Name of the host when known, e.g. a.root-servers.net. */
  hostName?: string
  protocol: 'dns-udp' | 'dns-tcp' | 'https' | 'tls' | 'tcp' | 'quic' | 'local'
  /** Exactly what was sent, e.g. "www.example.com A" or "8.8.8.8". */
  sent: string
  ok: boolean
  ms: number
  detail?: string
  /** Answered from the lookup server's cache rather than a new request. */
  cached?: boolean
}

// --- Releases ---

/** The latest Packetwalk release on GitHub, as the lookup server last saw it. */
export interface ReleaseResponse {
  /** "1.6.2"; missing when GitHub couldn't be asked and nothing is cached. */
  version?: string
  url?: string
  publishedAt?: string
  calls: CallRecord[]
  error?: string
}

// --- DNS ---

export const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'SRV', 'CAA', 'PTR', 'DS', 'DNSKEY', 'TLSA'] as const
export type DnsType = (typeof DNS_TYPES)[number]

export interface DnsRecord {
  name: string
  type: string
  ttl: number
  data: string
}

export type StepOutcome = 'referral' | 'answer' | 'cname' | 'nxdomain' | 'nodata' | 'error'

export interface TraceStep {
  server: { ip: string; name?: string }
  /** The zone this server was asked as an authority for; "." is the root. */
  zone: string
  question: { name: string; type: string }
  protocol: 'udp' | 'tcp'
  ms: number
  outcome: StepOutcome
  rcode?: string
  authoritative?: boolean
  /** On a referral: the zone handed down and its name servers. */
  referral?: { zone: string; nameservers: string[]; glue: { name: string; ip: string }[] }
  answers: DnsRecord[]
  error?: string
  /** 0 for the main lookup; 1+ while finding a name server's own address. */
  depth: number
  /** Why a nested lookup happened. */
  purpose?: string
}

export interface TraceResponse {
  question: { name: string; type: DnsType }
  status: 'ok' | 'nxdomain' | 'nodata' | 'error'
  error?: string
  /** Each alias followed, in order. */
  chain: { name: string; target: string; ttl: number }[]
  /** Final records of the asked type. */
  answers: DnsRecord[]
  steps: TraceStep[]
  ms: number
  calls: CallRecord[]
}

// --- IP ---

export interface GeoResult {
  country?: { code: string; name: string }
  region?: string
  city?: string
  continent?: string
  location?: { latitude: number; longitude: number }
  asn?: { number: number; organization: string }
  database: string
}

export interface RdapResult {
  source: string
  handle?: string
  name?: string
  type?: string
  range?: string
  cidrs: string[]
  country?: string
  registrant?: string
  abuseEmails: string[]
  registered?: string
  lastChanged?: string
}

/** RIPEstat's RPKI outcomes, plus "error" when the check itself failed. */
export type RpkiStatus = 'valid' | 'invalid_asn' | 'invalid_length' | 'unknown'

export interface BgpResult {
  source: string
  /** False when no route collector sees a route to the address. */
  announced: boolean
  /** The most specific announced prefix holding the address. */
  prefix?: string
  origins: {
    asn: number
    holder?: string
    /** The registry that assigned the AS number, e.g. "RIPE NCC" or "ARIN". */
    registry?: string
    rpki: RpkiStatus | 'error'
    /** The ROAs the validator weighed: which AS may announce which prefix, up to which length. */
    roas: { asn: number; prefix: string; maxLength: number }[]
    error?: string
  }[]
  /** Origins beyond the ones looked up. */
  moreOrigins?: number
  /** For an announced prefix: how many of RIPE's full-feed route collector peers see it. */
  visibility?: { seeing: number; total: number }
  /** Every origin AS and prefix that covered the address, most recently seen first. */
  history?: BgpHistoryEntry[]
  /** Entries left out after the first ones. */
  moreHistory?: number
  /** The period the history covers. */
  historySince?: string
  historyUntil?: string
  /** Set when the visibility or history calls failed; the rest of the result still stands. */
  historyError?: string
}

export interface BgpHistoryEntry {
  asn: number
  prefix: string
  firstSeen: string
  lastSeen: string
  /** Still announced at the end of the history. */
  current: boolean
  /** Seen for less than 30 days in all: often a leak, a hijack or a test. */
  brief: boolean
  /** Wider than any real allocation (IPv4 shorter than /8, IPv6 shorter than /16): a leaked aggregate, not a network's route. */
  wide: boolean
}

export interface DnsblResult {
  list: string
  zone: string
  listed: boolean
  /** Return codes with their meaning, when listed. A policy code (e.g. Spamhaus PBL) marks a range type, not abuse. */
  codes: { code: string; meaning: string; policy: boolean }[]
  /** Set when the list refused or failed the query. */
  error?: string
}

export interface AbuseIpdbResult {
  score: number
  reports: number
  lastReported?: string
  usageType?: string
  isp?: string
  domain?: string
  isTor?: boolean
  isWhitelisted?: boolean
}

/** The range lists a cloud lookup used: which edition, and how old the server's copy is. */
export interface CloudSource {
  cloud: CloudId
  feeds: RangeFeed[]
  /** When the lookup server downloaded them, ISO 8601. */
  fetched?: string
  /** Set when the list couldn't be loaded; the other clouds are still checked. */
  error?: string
}

export interface CloudResult {
  /** Every published prefix that contains the address, most specific first, all clouds together. */
  matches: CloudMatch[]
  sources: CloudSource[]
}

export interface ProviderResult<T> {
  ok: boolean
  data?: T
  error?: string
}

export interface IpResponse {
  ip: string
  geo?: ProviderResult<GeoResult>
  cloud?: ProviderResult<CloudResult>
  bgp?: ProviderResult<BgpResult>
  ptr?: ProviderResult<string[]>
  rdap?: ProviderResult<RdapResult>
  dnsbl?: ProviderResult<DnsblResult[]>
  abuseipdb?: ProviderResult<AbuseIpdbResult>
  calls: CallRecord[]
}

/** Microsoft's Azure service tags as the lookup server holds them, for the Service tags page. */
export interface ServiceTagsResponse {
  file: CloudRangeFile
  calls: CallRecord[]
  /** Set when a refresh failed and the server sent its older copy. */
  error?: string
}

export interface ApiError {
  error: string
  /** 401: the server needs sign-in and there is no session. */
  signIn?: boolean
  /** 403 after sign-in: the account that may not use this server. */
  user?: string
}

// --- TLS ---

export interface TlsResponse {
  host: string
  port: number
  /** The address connected to. */
  address?: string
  status: 'ok' | 'error'
  error?: string
  /** E.g. TLSv1.3. */
  protocol?: string
  cipher?: string
  /** The application protocol agreed, e.g. h2. */
  alpn?: string
  /** Whether the lookup server's own trust store (Node's Mozilla list) accepts the chain for this host. */
  trusted?: boolean
  /** Why not, e.g. CERT_HAS_EXPIRED or ERR_TLS_CERT_ALTNAME_INVALID. */
  trustError?: string
  /** The certificates, leaf first, as PEM. */
  chain: string[]
  ms: number
  calls: CallRecord[]
}

export interface TlsProbeResult {
  /** A TLS version (TLSv1 … TLSv1.3) or an ALPN protocol (h2, http/1.1). */
  name: string
  /** accepted: the handshake worked; refused: the server turned it down; no-answer: timed out; error: anything else. */
  state: 'accepted' | 'refused' | 'no-answer' | 'error'
  /** The version agreed, when accepted. */
  protocol?: string
  cipher?: string
  detail?: string
  ms: number
}

export interface TlsProbeResponse {
  host: string
  port: number
  address?: string
  status: 'ok' | 'error'
  error?: string
  /** One handshake per version, each offering only that version. */
  versions: TlsProbeResult[]
  /** One handshake per application protocol, each offering only that one. */
  alpn: TlsProbeResult[]
  /** Whether a QUIC server answers on the same port over UDP, as HTTP/3 needs; protocol lists its QUIC versions. */
  http3?: TlsProbeResult
  ms: number
  calls: CallRecord[]
}

// --- Port check ---

/** The most ports one check may try, so the lookup server can't be used as a port scanner. */
export const MAX_PORTS_PER_CHECK = 10

export interface PortResult {
  port: number
  /** open: a TCP connection was accepted; closed: refused; filtered: no answer in time; error: anything else. */
  state: 'open' | 'closed' | 'filtered' | 'error'
  ms: number
  detail?: string
}

export interface PortCheckResponse {
  host: string
  address?: string
  status: 'ok' | 'error'
  error?: string
  ports: PortResult[]
  ms: number
  calls: CallRecord[]
}
