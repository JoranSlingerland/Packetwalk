import { RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { releaseNotesUrl, versionLabel } from '@/core/app/version'
import { APP_VERSION, dismissUpdate, updateLater, updateNow, useUpdateOffer } from '@/lib/update'

/** A card in the bottom corner when a newer release has been deployed than the one this page runs. */
export function UpdatePrompt() {
  const { visible, available } = useUpdateOffer()
  if (!visible) return null
  return (
    <section
      aria-live="polite"
      aria-label="Update available"
      className="fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))] animate-in space-y-3 rounded-lg border bg-background p-4 text-sm shadow-lg duration-200 fade-in slide-in-from-bottom-2"
    >
      <button
        type="button"
        onClick={dismissUpdate}
        className="absolute top-2 right-2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label="Dismiss: don't offer this version again"
      >
        <X className="size-4" />
      </button>
      <div className="space-y-1 pr-6">
        <p className="font-medium">{available ? `Packetwalk ${versionLabel(available)} is available` : 'A new version of Packetwalk is available'}</p>
        <p className="text-xs text-muted-foreground">
          You're on {versionLabel(APP_VERSION)}. Updating reloads every open Packetwalk tab.{' '}
          <a href={releaseNotesUrl(available)} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
            What's new
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={updateNow}>
          <RefreshCw aria-hidden />
          Update now
        </Button>
        <Button size="sm" variant="outline" onClick={updateLater}>
          Later
        </Button>
      </div>
    </section>
  )
}
