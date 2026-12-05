import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { createPortal } from 'react-dom'
import { autoUpdate, flip, offset, shift, useFloating, type Placement } from '@floating-ui/react-dom'
import { cn } from '@/lib/utils'

/** The one look for every hover hint and hover panel in the app. */
export const tooltipSurface = 'z-50 rounded-md border bg-popover text-xs text-popover-foreground shadow-md'

const DELAY_MS = 300
// Moving from one hint to the next shows the next at once, as native title boxes do.
let lastClosed = 0

/**
 * Shows `content` on hover and keyboard focus, in place of the browser's own
 * title box. Inside a modal <dialog> (the command palette, the mobile menu)
 * it renders into that dialog, since the page body sits under it.
 */
export function Tip({
  content,
  children,
  side = 'top',
  align = 'center',
  className,
  onOpenChange,
}: {
  content: ReactNode
  children: ReactElement
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  className?: string
  onOpenChange?: (open: boolean) => void
}) {
  const id = useId()
  const [container, setContainer] = useState<Element | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const placement: Placement = align === 'center' ? side : `${side}-${align}`
  // Callback setters, not ref objects: Floating UI reads the elements when they mount.
  const {
    refs: { setReference, setFloating },
    floatingStyles,
    isPositioned,
  } = useFloating({
    open: container !== null,
    placement,
    strategy: 'fixed',
    // Plain top/left: a transform would fight any CSS on the element, and nothing here animates.
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
  })

  const show = (trigger: Element) => {
    window.clearTimeout(timer.current)
    setContainer((c) => c ?? trigger.closest('dialog') ?? document.body)
    onOpenChange?.(true)
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    setContainer((c) => {
      if (c) {
        lastClosed = Date.now()
        onOpenChange?.(false)
      }
      return null
    })
  }

  // Escape closes it, as with the native box.
  useEffect(() => {
    if (!container) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => () => window.clearTimeout(timer.current), [])

  if (content === undefined || content === null || content === false || content === '') return children
  // Slot merges these into the child element: its own handlers run first, and both refs are set.
  return (
    <>
      <Slot
        ref={setReference}
        aria-describedby={container ? id : undefined}
        onPointerEnter={(e) => {
          const el = e.currentTarget
          window.clearTimeout(timer.current)
          if (Date.now() - lastClosed < DELAY_MS) show(el)
          else timer.current = window.setTimeout(() => show(el), DELAY_MS)
        }}
        onPointerLeave={hide}
        onPointerDown={hide}
        // Keyboard focus only: a click also focuses, and shouldn't pop the hint back up.
        onFocus={(e) => e.target.matches(':focus-visible') && show(e.currentTarget)}
        onBlur={hide}
      >
        {children}
      </Slot>
      {container &&
        createPortal(
          <div
            ref={setFloating}
            id={id}
            role="tooltip"
            // Hidden until Floating UI has placed it, so it never shows at the corner first.
            style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}
            className={cn(tooltipSurface, 'max-w-xs px-2.5 py-1.5 leading-snug', className)}
          >
            {content}
          </div>,
          container,
        )}
    </>
  )
}
