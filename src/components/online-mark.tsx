import { Globe } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Marks a tool that can use online lookups. Nothing is sent until the user turns them on. */
export function OnlineMark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 text-muted-foreground', className)} title="Can use online lookups">
      <Globe className="size-3.5" aria-hidden />
      <span className="sr-only">(can use online lookups)</span>
    </span>
  )
}
