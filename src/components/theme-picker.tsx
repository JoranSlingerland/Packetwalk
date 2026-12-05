import { useId } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { Tip } from '@/components/ui/tooltip'
import { setTheme, useTheme, type Theme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'Same as the system', icon: Monitor },
]

/** Light, dark or follow the OS. Real radio inputs, like Segmented, so the arrow keys move between them. */
export function ThemePicker() {
  const theme = useTheme()
  const name = useId()
  return (
    <div role="radiogroup" aria-label="Colour theme" className="inline-flex shrink-0 rounded-md bg-muted p-0.5">
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <Tip key={value} content={label}>
          <label
            className={cn(
              'flex cursor-pointer items-center rounded p-1 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/60',
              theme === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <input type="radio" className="sr-only" name={name} value={value} checked={theme === value} onChange={() => setTheme(value)} aria-label={label} />
            <Icon className="size-3.5" aria-hidden />
          </label>
        </Tip>
      ))}
    </div>
  )
}
