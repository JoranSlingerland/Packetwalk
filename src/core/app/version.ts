// Version labels and the rules for when to offer an update. No browser APIs, so it is testable.

const RELEASES = 'https://github.com/JoranSlingerland/Packetwalk/releases'

/** True for a tagged release ("1.6.1"); false for "edge", "dev" or a PR build. */
export function isRelease(version: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(version)
}

/** Orders two releases: negative when a is older, 0 when equal, positive when newer. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** True when `latest` is a newer release than `deployed`. Builds that aren't releases ("edge", "dev") are never behind. */
export function isBehind(deployed: string, latest: string): boolean {
  return isRelease(deployed) && isRelease(latest) && compareVersions(latest, deployed) > 0
}

/** "v1.6.1" for a release, the name as is otherwise ("edge", "dev"). */
export function versionLabel(version: string): string {
  return isRelease(version) ? `v${version}` : version
}

/** The release notes for a release, or the list of releases for anything else. */
export function releaseNotesUrl(version: string): string {
  return isRelease(version) ? `${RELEASES}/tag/v${version}` : RELEASES
}

/** The shape of /version.json, or undefined when it isn't one. */
export function parseVersionFile(value: unknown): { version: string; commit: string } | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { version, commit } = value as Record<string, unknown>
  if (typeof version !== 'string' || version === '') return undefined
  return { version, commit: typeof commit === 'string' ? commit : '' }
}

/** What the user last said about an update offer, kept across visits. */
export interface UpdateChoice {
  /** "Dismiss": don't offer this version again. Unknown versions are kept as "". */
  dismissed?: string
  /** "Later": not before this time (ms since the epoch). */
  snoozedUntil?: number
}

/** How long "Later" hides the offer. */
export const SNOOZE_MS = 4 * 60 * 60 * 1000

/**
 * Whether to show the offer. `available` is the waiting version, "" when /version.json
 * couldn't be read. A dismissal holds only for the version it was given for, so a later
 * release is offered again; a snooze holds for every version until it runs out.
 */
export function shouldOffer(available: string, choice: UpdateChoice, now: number): boolean {
  if (choice.dismissed !== undefined && choice.dismissed === available) return false
  if (choice.snoozedUntil !== undefined && now < choice.snoozedUntil) return false
  return true
}

/** Reads the stored choice, ignoring anything malformed. */
export function parseUpdateChoice(raw: string | null): UpdateChoice {
  if (!raw) return {}
  try {
    const v: unknown = JSON.parse(raw)
    if (typeof v !== 'object' || v === null) return {}
    const { dismissed, snoozedUntil } = v as Record<string, unknown>
    return {
      ...(typeof dismissed === 'string' ? { dismissed } : {}),
      ...(typeof snoozedUntil === 'number' && Number.isFinite(snoozedUntil) ? { snoozedUntil } : {}),
    }
  } catch {
    return {}
  }
}
