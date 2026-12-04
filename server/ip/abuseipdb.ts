import type { AbuseIpdbResult, CallRecord } from '../../src/core/online/api'
import { recordedFetch } from '../calls'

interface AbuseIpdbCheck {
  data: {
    abuseConfidenceScore: number
    totalReports: number
    lastReportedAt?: string | null
    usageType?: string | null
    isp?: string | null
    domain?: string | null
    isTor?: boolean
    isWhitelisted?: boolean | null
  }
}

export async function abuseIpdbLookup(ip: string, apiKey: string, calls: CallRecord[]): Promise<AbuseIpdbResult> {
  const url = `https://api.abuseipdb.com/api/v2/check?ipAddress=${encodeURIComponent(ip)}&maxAgeInDays=90`
  const { data: d } = (await recordedFetch(calls, 'abuseipdb', url, ip, { headers: { Key: apiKey, Accept: 'application/json' } })) as AbuseIpdbCheck
  return {
    score: d.abuseConfidenceScore,
    reports: d.totalReports,
    lastReported: d.lastReportedAt ?? undefined,
    usageType: d.usageType ?? undefined,
    isp: d.isp ?? undefined,
    domain: d.domain ?? undefined,
    isTor: d.isTor,
    isWhitelisted: d.isWhitelisted ?? undefined,
  }
}
