import { useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const typingOrChoosing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || !!t.closest('input, textarea, select, [role=radiogroup], dialog[open]'))

/** ← and → step back and forward, unless the cursor is in a field or a choice that uses the arrows itself. */
function useStepKeys(back: () => void, next: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || typingOrChoosing(e.target)) return
      e.preventDefault()
      if (e.key === 'ArrowLeft') back()
      else next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [back, next])
}

/** Back and Next, with one dot per step to jump straight to it. */
export function StepNav({ titles, index, onChange }: { titles: string[]; index: number; onChange: (index: number) => void }) {
  const last = titles.length - 1
  const back = () => index > 0 && onChange(index - 1)
  const next = () => index < last && onChange(index + 1)
  useStepKeys(back, next)
  return (
    <nav aria-label="Steps" className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button variant="outline" size="sm" onClick={back} disabled={index === 0}>
        <ChevronLeft aria-hidden />
        Back
      </Button>
      <ol className="flex items-center gap-1.5">
        {titles.map((t, i) => (
          <li key={i} className="flex">
            <button
              type="button"
              onClick={() => onChange(i)}
              title={`${i + 1}. ${t}`}
              aria-label={`Step ${i + 1}: ${t}`}
              aria-current={i === index ? 'step' : undefined}
              className={cn(
                'h-2.5 rounded-full transition-[width,background-color] duration-200 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
                i === index ? 'w-7 bg-(--group)' : 'w-2.5 hover:bg-foreground/40',
                i < index && 'bg-(--group)/45',
                i > index && 'bg-foreground/15',
              )}
            />
          </li>
        ))}
      </ol>
      <Button size="sm" onClick={next} disabled={index === last}>
        Next
        <ChevronRight aria-hidden />
      </Button>
      <span className="text-sm text-muted-foreground">
        Step {index + 1} of {titles.length}
        <span className="hidden sm:inline"> · ← and → work too</span>
      </span>
    </nav>
  )
}
