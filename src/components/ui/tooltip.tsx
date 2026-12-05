import { useRef, useState, type ReactElement, type ReactNode } from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { cn } from '@/lib/utils'

/** The one look for every hover hint and hover panel in the app. */
export const tooltipSurface = 'z-50 rounded-md border bg-popover text-xs text-popover-foreground shadow-md'

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={300} skipDelayDuration={200}>
      {children}
    </TooltipPrimitive.Provider>
  )
}

/**
 * Shows `content` on hover and keyboard focus, in place of the browser's
 * own title box. Inside a modal <dialog> (the command palette, the mobile
 * menu) it renders into that dialog, since the page body sits under it.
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
  // Typed as a button for Radix; with asChild it is whatever element `children` is.
  const trigger = useRef<HTMLButtonElement>(null)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  if (content === undefined || content === null || content === false || content === '') return children
  return (
    <TooltipPrimitive.Root
      onOpenChange={(open) => {
        if (open) setContainer(trigger.current?.closest('dialog') ?? null)
        onOpenChange?.(open)
      }}
    >
      <TooltipPrimitive.Trigger asChild ref={trigger}>
        {children}
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal container={container}>
        <TooltipPrimitive.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className={cn(
            tooltipSurface,
            'max-w-xs px-2.5 py-1.5 leading-snug duration-100 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=instant-open]:animate-in data-[state=instant-open]:fade-in-0',
            className,
          )}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
