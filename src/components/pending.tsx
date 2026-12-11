import { useEffect, useState, type ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** A turning circle for work in progress; it stands still for people who asked for less motion. */
export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle aria-hidden className={cn('size-4 shrink-0 motion-safe:animate-spin', className)} />
}

/** Whole seconds since the component appeared. */
function useSeconds(): number {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const started = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  return seconds
}

export interface SlowHint {
  /** Seconds of waiting before the hint shows. */
  after: number
  text: string
}

/**
 * What a request is waiting for, while it waits: what was asked, for how long, why it can be slow,
 * and a way to stop waiting. Shown only while the request runs.
 */
export function Pending({ label, items, hints = [], onStop }: { label: string; items?: string[]; hints?: SlowHint[]; onStop?: () => void }) {
  const seconds = useSeconds()
  const shown = hints.filter((h) => seconds >= h.after)
  return (
    <output className="block space-y-1.5 rounded-md border border-dashed px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Spinner className="text-muted-foreground" />
        <span>{label}</span>
        {items?.map((i) => (
          <span key={i} className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
            {i}
          </span>
        ))}
        {seconds > 0 && <span className="text-muted-foreground tabular-nums">{seconds} s</span>}
        {onStop && (
          <Button type="button" variant="ghost" size="sm" className="ml-auto h-7" onClick={onStop}>
            Stop
          </Button>
        )}
      </div>
      {shown.map((h) => (
        <p key={h.text} className="text-muted-foreground">
          {h.text}
        </p>
      ))}
    </output>
  )
}

/** Results from the previous request, faded while a new one runs, so they don't pass for its answer. */
export function Stale({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <div aria-busy={busy} className={cn('transition-opacity duration-200', busy && 'opacity-40')}>
      {children}
    </div>
  )
}
