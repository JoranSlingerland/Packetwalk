import { describe, expect, it } from 'vitest'
import { mapHref, timeAgo } from '@/lib/time'

describe('timeAgo', () => {
  const now = Date.parse('2026-12-05T12:00:00Z')
  it('rounds to a readable unit', () => {
    expect(timeAgo('2026-12-05T11:59:30Z', now)).toBe('just now')
    expect(timeAgo('2026-12-05T11:35:00Z', now)).toBe('25 min ago')
    expect(timeAgo('2026-12-05T09:00:00Z', now)).toBe('3 h ago')
    expect(timeAgo('2026-12-05T07:30:00Z', now)).toBe('4.5 h ago')
    expect(timeAgo('2026-12-01T12:00:00Z', now)).toBe('4 days ago')
    expect(timeAgo('2026-12-05T12:00:05Z', now)).toBe('just now')
  })
})

describe('mapHref', () => {
  it('centres OpenStreetMap on the point with a marker', () => {
    expect(mapHref(37.422, -122.085)).toBe('https://www.openstreetmap.org/?mlat=37.422&mlon=-122.085#map=11/37.422/-122.085')
  })
})
