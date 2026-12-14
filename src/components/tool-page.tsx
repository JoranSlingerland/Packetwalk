import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { groupColor, toolForPath } from '@/tools/registry'

/** Page frame: left-aligned next to the menu, using wide screens up to 1920px. */
export function ToolPage({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const location = useLocation()
  const tool = toolForPath(location.pathname)
  const page = useRef<HTMLDivElement>(null)
  // Arriving from the command palette, keyboard first: put the cursor in the page's first field.
  const arrival = (location.state as { focus?: boolean } | null)?.focus ? location.key : undefined
  useEffect(() => {
    // A field marked data-arrival-focus wins (e.g. the port filter when a port was asked for); else the first text field.
    const field =
      page.current?.querySelector<HTMLElement>('[data-arrival-focus]') ??
      page.current?.querySelector<HTMLElement>('input:not([type=checkbox],[type=radio]), textarea')
    if (arrival) field?.focus()
  }, [arrival])
  return (
    <div ref={page} className="max-w-[120rem] space-y-7" style={{ '--group': tool ? groupColor[tool.group] : 'var(--primary)' } as CSSProperties}>
      <header className="space-y-1.5">
        <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-[1.7rem]">
          <span className="h-6 w-1 shrink-0 rounded-full bg-(--group)" aria-hidden />
          {title}
        </h1>
        {description && <p className="max-w-[75ch] pl-4 text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </header>
      {children}
    </div>
  )
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-[0.95rem] font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** An error under a field. Give it an `id` and point the field's aria-describedby at it, so a screen reader says why the field is invalid. */
export function ErrorText({ id, children }: { id?: string; children: ReactNode }) {
  return (
    // <output> is a status live region, so the message is also read out when it appears.
    <output id={id} className="block text-sm text-destructive">
      {children}
    </output>
  )
}

export function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}

/** Label/value pairs in two columns. Values render monospaced. */
export function FactList({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-mono break-all">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
