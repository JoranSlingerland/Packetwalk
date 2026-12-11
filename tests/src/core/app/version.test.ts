import { describe, expect, it } from 'vitest'
import {
  compareVersions,
  isBehind,
  isRelease,
  parseUpdateChoice,
  parseVersionFile,
  releaseNotesUrl,
  shouldOffer,
  SNOOZE_MS,
  versionLabel,
} from '@/core/app/version'

describe('version labels', () => {
  it('tells releases from other builds', () => {
    expect(isRelease('1.6.1')).toBe(true)
    expect(isRelease('10.0.12')).toBe(true)
    for (const v of ['edge', 'dev', 'pr-60', 'v1.6.1', '1.6', '']) expect(isRelease(v)).toBe(false)
  })

  it('prefixes releases with v and leaves other names alone', () => {
    expect(versionLabel('1.6.1')).toBe('v1.6.1')
    expect(versionLabel('edge')).toBe('edge')
    expect(versionLabel('dev')).toBe('dev')
  })

  it('links a release to its notes and anything else to the list', () => {
    expect(releaseNotesUrl('1.6.1')).toBe('https://github.com/JoranSlingerland/Packetwalk/releases/tag/v1.6.1')
    expect(releaseNotesUrl('edge')).toBe('https://github.com/JoranSlingerland/Packetwalk/releases')
    expect(releaseNotesUrl('')).toBe('https://github.com/JoranSlingerland/Packetwalk/releases')
  })
})

describe('comparing releases', () => {
  it('orders by major, minor, then patch, as numbers', () => {
    expect(compareVersions('1.6.2', '1.6.1')).toBeGreaterThan(0)
    expect(compareVersions('1.6.1', '1.6.1')).toBe(0)
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareVersions('2.0.0', '1.99.99')).toBeGreaterThan(0)
    expect(compareVersions('1.6.10', '1.6.9')).toBeGreaterThan(0)
    expect(compareVersions('1.5.9', '1.6.0')).toBeLessThan(0)
  })

  it('calls a deployment behind only when both are releases and GitHub has a newer one', () => {
    expect(isBehind('1.6.1', '1.6.2')).toBe(true)
    expect(isBehind('1.6.2', '1.6.2')).toBe(false)
    expect(isBehind('1.6.3', '1.6.2')).toBe(false)
    expect(isBehind('edge', '1.6.2')).toBe(false)
    expect(isBehind('dev', '1.6.2')).toBe(false)
    expect(isBehind('', '1.6.2')).toBe(false)
    expect(isBehind('1.6.1', '')).toBe(false)
  })
})

describe('parseVersionFile', () => {
  it('reads the version and commit', () => {
    expect(parseVersionFile({ version: '1.6.2', commit: 'ee96e05' })).toEqual({ version: '1.6.2', commit: 'ee96e05' })
    expect(parseVersionFile({ version: 'edge' })).toEqual({ version: 'edge', commit: '' })
  })

  it('rejects anything else', () => {
    for (const v of [null, 'x', 3, [], {}, { version: '' }, { version: 2 }]) expect(parseVersionFile(v)).toBeUndefined()
  })
})

describe('shouldOffer', () => {
  const now = 1_000_000_000_000

  it('offers when nothing was chosen', () => {
    expect(shouldOffer('1.6.2', {}, now)).toBe(true)
    expect(shouldOffer('', {}, now)).toBe(true)
  })

  it('holds a dismissal only for the version it was given for', () => {
    expect(shouldOffer('1.6.2', { dismissed: '1.6.2' }, now)).toBe(false)
    expect(shouldOffer('1.6.3', { dismissed: '1.6.2' }, now)).toBe(true)
    // When the version couldn't be read, a dismissal of the unknown version holds for it.
    expect(shouldOffer('', { dismissed: '' }, now)).toBe(false)
    expect(shouldOffer('1.6.2', { dismissed: '' }, now)).toBe(true)
  })

  it('holds a snooze for every version until it runs out', () => {
    const choice = { snoozedUntil: now + SNOOZE_MS }
    expect(shouldOffer('1.6.2', choice, now)).toBe(false)
    expect(shouldOffer('1.7.0', choice, now + SNOOZE_MS - 1)).toBe(false)
    expect(shouldOffer('1.7.0', choice, now + SNOOZE_MS)).toBe(true)
  })
})

describe('parseUpdateChoice', () => {
  it('reads a stored choice', () => {
    expect(parseUpdateChoice('{"dismissed":"1.6.2"}')).toEqual({ dismissed: '1.6.2' })
    expect(parseUpdateChoice('{"snoozedUntil":5,"dismissed":""}')).toEqual({ snoozedUntil: 5, dismissed: '' })
  })

  it('ignores missing or malformed values', () => {
    expect(parseUpdateChoice(null)).toEqual({})
    expect(parseUpdateChoice('')).toEqual({})
    expect(parseUpdateChoice('not json')).toEqual({})
    expect(parseUpdateChoice('[1]')).toEqual({})
    expect(parseUpdateChoice('"x"')).toEqual({})
    expect(parseUpdateChoice('{"dismissed":3,"snoozedUntil":"soon"}')).toEqual({})
  })
})
