import { tools, type ToolDef } from '@/tools/registry'

export const OPEN_PALETTE_EVENT = 'packetwalk:open-palette'

/** Open the command palette from anywhere, such as a button. */
export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))

/** Tools whose title, slug, group or description hold every word typed; title matches first, built tools before planned ones. */
export function matchTools(query: string, list: ToolDef[] = tools): ToolDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const scored = list
    .map((t) => {
      const title = t.title.toLowerCase()
      const hay = `${title} ${t.slug} ${t.group} ${t.description} ${t.keywords ?? ''}`.toLowerCase()
      if (!words.every((w) => hay.includes(w))) return undefined
      const score = (words.every((w) => title.includes(w)) ? 0 : 2) + (title.startsWith(words[0] ?? '') ? 0 : 1) + (t.component ? 0 : 4)
      return { t, score }
    })
    .filter((x) => x !== undefined)
  return scored.sort((a, b) => a.score - b.score).map((x) => x.t)
}
