import { describe, expect, it } from 'vitest'
import { ENCAPSULATION, HEADERS, headerById, OSI_LAYERS, WALKTHROUGHS } from '@/core/learn'
import { TOPIC_BY_PROTOCOL } from '@/core/learn/numbers'
import { IP_PROTOCOLS } from '@/core/net/ports'

describe('header layouts', () => {
  it.each(HEADERS.map((h) => [h.id, h] as const))('%s fills whole 32-bit rows, with no field split across rows', (_, h) => {
    let offset = 0
    const split: string[] = []
    for (const f of h.fields) {
      const start = offset % 32
      // A field either fits within its row, or starts a row and spans whole rows (addresses).
      const fits = f.bits > 32 ? start === 0 && f.bits % 32 === 0 : start + f.bits <= 32
      if (!fits) split.push(f.key)
      offset += f.bits
    }
    expect(split).toEqual([])
    expect(offset % 32).toBe(0)
  })

  it('has unique ids, and unique keys within each header', () => {
    expect(new Set(HEADERS.map((h) => h.id)).size).toBe(HEADERS.length)
    const repeated = HEADERS.filter((h) => {
      const keys = [...h.fields.map((f) => f.key), ...(h.after ?? []).map((a) => a.key)]
      return new Set(keys).size !== keys.length
    })
    expect(repeated.map((h) => h.id)).toEqual([])
  })

  it('draws the IPv4 and TCP headers at their real size', () => {
    const bytes = (id: string) => headerById(id)!.fields.reduce((n, f) => n + f.bits, 0) / 8
    expect(bytes('ipv4')).toBe(20)
    expect(bytes('ipv6')).toBe(40)
    expect(bytes('tcp')).toBe(20)
    expect(bytes('udp')).toBe(8)
  })
})

describe('walkthroughs', () => {
  it('has one for every IP protocol in the quick reference', () => {
    const numbers = new Set(WALKTHROUGHS.map((w) => w.number))
    expect(IP_PROTOCOLS.filter((p) => !numbers.has(p.number)).map((p) => p.name)).toEqual([])
  })

  it('is linked from the quick reference by protocol number', () => {
    const byNumber = Object.fromEntries(WALKTHROUGHS.filter((w) => w.number !== undefined).map((w) => [w.number, w.id]))
    expect(TOPIC_BY_PROTOCOL).toEqual(byNumber)
  })

  it('has unique ids', () => {
    expect(new Set(WALKTHROUGHS.map((w) => w.id)).size).toBe(WALKTHROUGHS.length)
  })

  it.each(WALKTHROUGHS.map((w) => [w.name, w] as const))('%s points only at real actors and fields', (_, w) => {
    const problems: string[] = []
    for (const s of w.steps) {
      if (s.text.length === 0) problems.push(`${s.title}: no text`)
      for (const m of s.messages ?? [])
        if (m.from === m.to || m.from >= w.actors.length || m.to >= w.actors.length) problems.push(`${s.title}: ${m.label}: bad actors`)
      if (!s.header) continue
      const h = headerById(s.header.id)
      if (!h) {
        problems.push(`${s.title}: no header ${s.header.id}`)
        continue
      }
      const keys = new Set(h.fields.map((f) => f.key))
      for (const k of [...s.header.highlight, ...Object.keys(s.header.values ?? {})]) if (!keys.has(k)) problems.push(`${s.title}: no field ${k}`)
    }
    expect(problems).toEqual([])
    expect(w.steps.length).toBeGreaterThanOrEqual(3)
  })
})

describe('OSI model', () => {
  it('lists the seven layers from the top down', () => {
    expect(OSI_LAYERS.map((l) => l.number)).toEqual([7, 6, 5, 4, 3, 2, 1])
  })

  it('wraps the request in layers that exist', () => {
    const layers = new Set(OSI_LAYERS.map((l) => l.number))
    const missing = ENCAPSULATION.flatMap((s) => [s.layer, ...s.parts.map((p) => p.layer)]).filter((l) => !layers.has(l))
    expect(missing).toEqual([])
  })
})
