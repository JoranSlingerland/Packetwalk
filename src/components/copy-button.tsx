import { useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Copies `text`. With an empty `label` it is icon-only; `name` then says what it copies to a screen reader
 * (default "Copy <text>"). A failed copy, such as a denied clipboard permission, says so in place.
 */
export function CopyButton({ text, label = 'Copy', name }: { text: string; label?: string; name?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
    setTimeout(() => setState('idle'), 1500)
  }
  const shown = state === 'copied' ? 'Copied' : state === 'failed' ? "Couldn't copy" : label
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      // Icon-only it sits inline in a fact list: 24px tall, pulled into the text line so its row keeps the list's rhythm.
      className={label ? undefined : '-my-0.5 h-6 font-sans has-[>svg]:px-1.5'}
      onClick={copy}
      disabled={!text}
      aria-label={label ? undefined : state === 'idle' ? (name ?? `Copy ${text}`) : shown}
    >
      {state === 'copied' ? <Check /> : state === 'failed' ? <X /> : <Copy />}
      {shown}
    </Button>
  )
}
