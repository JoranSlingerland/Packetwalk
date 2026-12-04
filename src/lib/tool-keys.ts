import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { tools, type ToolDef } from '@/tools/registry'

/** The built tool before or after this one, in menu order, wrapping around. From the home page, ↓ opens the first tool and ↑ the last. */
export function adjacentTool(slug: string | undefined, step: 1 | -1, list: ToolDef[] = tools): ToolDef | undefined {
  const built = list.filter((t) => t.component)
  if (built.length === 0) return undefined
  const at = built.findIndex((t) => t.slug === slug)
  if (at === -1) return step === 1 ? built[0] : built.at(-1)
  return built[(at + step + built.length) % built.length]
}

const inField = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

/**
 * ↑ and ↓ switch to the previous or next tool while the cursor isn't in a
 * field; Alt+↑ and Alt+↓ work from inside a field too. Page Up, Page Down
 * and Space still scroll.
 */
export function useToolArrowKeys() {
  const navigate = useNavigate()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (!e.altKey && inField(e.target)) return
      if (document.querySelector('dialog[open]')) return
      // Read the address now, not from the last render: fast repeated presses would otherwise all start from the same tool.
      const next = adjacentTool(window.location.pathname.slice(1) || undefined, e.key === 'ArrowDown' ? 1 : -1)
      if (!next) return
      e.preventDefault()
      void navigate(`/${next.slug}`)
      window.scrollTo(0, 0)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])
}
