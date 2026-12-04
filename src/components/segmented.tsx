import { useId } from 'react'
import { cn } from '@/lib/utils'

interface SegmentedProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string }[]
  'aria-label': string
}

/**
 * A row of mutually exclusive options, for switching a tool's mode. Real radio
 * inputs underneath, so Tab enters the group once and the arrow keys move
 * between options, as screen readers expect.
 */
export function Segmented<T extends string>({ value, onChange, options, ...rest }: SegmentedProps<T>) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={rest['aria-label']} className="inline-flex max-w-full flex-wrap rounded-md bg-muted p-0.5 text-sm">
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            'cursor-pointer rounded px-3 py-1 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/60',
            value === o.value ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <input type="radio" className="sr-only" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  )
}
