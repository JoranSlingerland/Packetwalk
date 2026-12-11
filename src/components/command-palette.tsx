import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import { CornerDownLeft, Globe, Search } from 'lucide-react'
import { quickActions, quickOpenHref } from '@/lib/quick-open'
import { findPorts, parsePortQuery } from '@/core/net/ports'
import { matchTools, OPEN_PALETTE_EVENT } from '@/lib/command-palette'
import { useOnlineLookups } from '@/lib/online'
import { cn } from '@/lib/utils'
import { Tip } from '@/components/ui/tooltip'
import { OnlineMark } from '@/components/online-mark'
import { groupColor, tools } from '@/tools/registry'

interface Item {
  id: string
  label: string
  hint?: string
  to: string
  state?: unknown
  color: string
  online?: boolean
  planned?: boolean
  /** A tool that can use online lookups (as opposed to an action that starts one). */
  canGoOnline?: boolean
}

function itemsFor(query: string): Item[] {
  const actions: Item[] = quickActions(query).map((a, i) => {
    const tool = tools.find((t) => t.slug === a.slug)
    return {
      id: `action-${i}`,
      label: a.label,
      hint: tool?.title,
      to: quickOpenHref(a),
      state: a.state,
      color: tool ? groupColor[tool.group] : 'var(--primary)',
      online: a.online,
    }
  })
  const found: Item[] = matchTools(query).map((t) => ({
    id: `tool-${t.slug}`,
    label: t.title,
    hint: t.component ? t.description : `Planned for v${t.release}`,
    to: `/${t.slug}`,
    color: groupColor[t.group],
    planned: !t.component,
    canGoOnline: t.online,
  }))
  // Service names ("ldap", "remote desktop") also find their ports, after the tools.
  const ports: Item[] =
    parsePortQuery(query) === undefined
      ? findPorts(query).map((p) => ({
          id: `port-${p.port}-${p.protocol}-${p.service}`,
          label: `${p.service}: ${p.protocol} ${p.port}`,
          hint: ['Quick reference', p.note].filter(Boolean).join(' · '),
          to: quickOpenHref({ slug: 'reference', params: { port: p.port.split('-')[0]! } }),
          color: groupColor.Reference,
        }))
      : []
  return [...actions, ...found, ...ports]
}

// The innermost target: an editor inside a shadow root (the Network planner's) shows only its host as e.target.
const isTyping = (e: Event) => {
  const el = e.composedPath()[0]
  return el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/**
 * Press / (or Ctrl+K) anywhere: type a tool's name, or paste an address,
 * prefix, host name or list, then Enter. A native modal dialog, so focus
 * stays inside and Escape closes it.
 */
export function CommandPalette() {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const navigate = useNavigate()
  const online = useOnlineLookups()
  const listId = useId()

  const items = itemsFor(query)
  const current = items[Math.min(active, items.length - 1)]

  useEffect(() => {
    const open = () => {
      const d = dialog.current
      if (!d || d.open) return
      setQuery('')
      setActive(0)
      d.showModal()
      input.current?.focus()
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e)
      const ctrlK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'
      if (!slash && !ctrlK) return
      e.preventDefault()
      open()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_PALETTE_EVENT, open)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_PALETTE_EVENT, open)
    }
  }, [])

  // Keep the highlighted row in view while arrowing through a long list.
  useEffect(() => {
    if (current) list.current?.querySelector(`[data-id="${current.id}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current])

  const go = (item: Item | undefined) => {
    if (!item) return
    dialog.current?.close()
    void navigate(item.to, { state: { ...(item.state as object | undefined), focus: true } })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const move = (by: number) => {
      e.preventDefault()
      if (items.length) setActive((i) => (Math.min(i, items.length - 1) + by + items.length) % items.length)
    }
    if (e.key === 'ArrowDown') move(1)
    else if (e.key === 'ArrowUp') move(-1)
    else if (e.key === 'Home' && e.ctrlKey) setActive(0)
    else if (e.key === 'End' && e.ctrlKey) setActive(items.length - 1)
    else if (e.key === 'Enter') {
      e.preventDefault()
      go(current)
    }
  }

  return (
    // A click on the dialog itself, not its content, is a click on the backdrop. Keyboard users close it with Escape.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      aria-label="Go to a tool or paste a value"
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="top-[12vh] mx-auto my-0 w-[min(40rem,calc(100vw-1.5rem))] max-w-none overflow-hidden rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/40 open:animate-in open:duration-150 open:zoom-in-95 open:fade-in"
    >
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
          aria-autocomplete="list"
          aria-label="Tool name, port, address, prefix, host name or list"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          placeholder="Tool name, port, or paste 10.0.0.0/16, 8.8.8.8, www.microsoft.com…"
          className="h-13 w-full bg-transparent font-mono text-base outline-none placeholder:font-sans placeholder:text-muted-foreground"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
        />
      </div>
      {/* A custom listbox: a <select> can't show two lines per option or follow a text field's arrow keys. */}
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role */}
      <div ref={list} id={listId} role="listbox" aria-label="Results" className="max-h-[min(26rem,60vh)] overflow-y-auto p-1.5">
        {items.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Not a tool, port, address, prefix or host name.</p>}
        {items.map((item) => {
          const selected = item === current
          return (
            // Options are picked with the arrow keys and Enter in the input above; the click is for the mouse.
            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              key={item.id}
              id={`${listId}-${item.id}`}
              data-id={item.id}
              tabIndex={-1}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
              role="option"
              aria-selected={selected}
              onMouseMove={() => setActive(items.indexOf(item))}
              onClick={() => go(item)}
              style={{ '--group': item.color } as CSSProperties}
              className={cn(
                'relative flex cursor-pointer items-center gap-3 rounded-md py-2 pr-3 pl-4 text-sm',
                'before:absolute before:inset-y-2 before:left-1 before:w-[3px] before:rounded-full before:bg-(--group)',
                selected && 'bg-accent',
                item.planned && 'text-muted-foreground before:opacity-40',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate', !item.planned && 'font-medium')}>{item.label}</span>
                {item.hint && <span className="block truncate text-xs text-muted-foreground">{item.hint}</span>}
              </span>
              {item.online && (
                <Tip content={online ? 'Starts the lookup when the page opens' : 'Online lookups are off: the page opens, and asks before anything is sent'}>
                  <span className={cn('flex shrink-0 items-center gap-1 text-xs', online ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground')}>
                    <Globe className="size-3.5" aria-hidden />
                    {online ? 'online' : 'online, off'}
                  </span>
                </Tip>
              )}
              {item.canGoOnline && <OnlineMark />}
              {selected && <CornerDownLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
            </div>
          )
        })}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t px-4 py-2 text-xs text-muted-foreground">
        <span>
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> to move
        </span>
        <span>
          <Kbd>Enter</Kbd> to open
        </span>
        <span>
          <Kbd>Esc</Kbd> to close
        </span>
        <span className="ml-auto">
          <Kbd>/</Kbd> or <Kbd>Ctrl K</Kbd> from any page, <Kbd>Alt ↑</Kbd> <Kbd>Alt ↓</Kbd> to switch tools
        </span>
      </p>
    </dialog>
  )
}

export function Kbd({ children, className }: { children: string; className?: string }) {
  return <kbd className={cn('rounded border bg-muted px-1.5 py-px font-sans text-[0.7rem] font-medium text-foreground', className)}>{children}</kbd>
}
