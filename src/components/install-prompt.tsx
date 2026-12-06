import { Download, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { dismissInstall, installApp, useCanInstall } from '@/lib/install'

/** A small card in the sidebar, shown only when the browser offers to install Packetwalk. */
export function InstallPrompt() {
  const canInstall = useCanInstall()
  if (!canInstall) return null
  return (
    <div className="relative space-y-2 rounded-lg border bg-background p-3 text-xs">
      <button
        type="button"
        onClick={dismissInstall}
        className="absolute top-1.5 right-1.5 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label="Not now: hide the install prompt"
      >
        <X className="size-3.5" />
      </button>
      <div className="space-y-0.5 pr-5">
        <p className="text-sm font-medium">Install Packetwalk</p>
        <p className="text-muted-foreground">Opens in its own window and works offline.</p>
      </div>
      <Button size="sm" onClick={() => void installApp()}>
        <Download aria-hidden />
        Install
      </Button>
    </div>
  )
}
