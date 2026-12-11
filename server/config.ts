import { z } from 'zod'
import { ALL_PROVIDERS, type ProviderId } from '../src/core/online/api'

const PROVIDER_IDS = ALL_PROVIDERS

// Compose passes unset variables as empty strings; treat those as unset.
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema)

const envSchema = z.object({
  PORT: optional(z.coerce.number().int().min(1).max(65535).default(8787)),
  GEO_DB_DIR: optional(z.string().default('server-data')),
  ABUSEIPDB_API_KEY: optional(z.string().optional()),
  RATE_LIMIT_PER_MINUTE: optional(z.coerce.number().int().positive().default(30)),
  // Port checks get their own, much tighter limit on top of the general one.
  PORT_CHECKS_PER_MINUTE: optional(z.coerce.number().int().positive().default(5)),
  // Who may use the lookup server once signed in (comma-separated emails). Unset: no sign-in needed.
  ALLOWED_EMAILS: optional(
    z
      .string()
      .default('')
      .transform((s) =>
        s
          .split(/[,\s]+/)
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().regex(/^[^@\s]+@[^@\s]+$/, { error: 'ALLOWED_EMAILS takes email addresses, separated by commas' }))),
  ),
  // Comma-separated provider ids to switch off, e.g. "rdap,dnsbl".
  DISABLED_PROVIDERS: optional(
    z
      .string()
      .default('')
      .transform((s) =>
        s
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]], { error: `Known providers: ${PROVIDER_IDS.join(', ')}` }))),
  ),
})

export interface Config {
  port: number
  geoDbDir: string
  abuseIpdbKey?: string
  rateLimitPerMinute: number
  portChecksPerMinute: number
  disabled: Set<ProviderId>
  /** Emails that may use the server once signed in; empty means no sign-in. */
  allowedEmails: string[]
}

/** Reads the server's settings from the environment; a bad value stops the server at start-up. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const r = envSchema.safeParse(env)
  if (!r.success) {
    const problems = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid server settings: ${problems}`)
  }
  const e = r.data
  return {
    port: e.PORT,
    geoDbDir: e.GEO_DB_DIR,
    abuseIpdbKey: e.ABUSEIPDB_API_KEY,
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    portChecksPerMinute: e.PORT_CHECKS_PER_MINUTE,
    disabled: new Set(e.DISABLED_PROVIDERS),
    allowedEmails: e.ALLOWED_EMAILS,
  }
}
