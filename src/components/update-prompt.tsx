import { RefreshCw, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { releaseNotesUrl, versionLabel } from '@/core/app/version'
import { APP_VERSION, dismissNotice, remindLater, updateNow, useUpdateNotices, type NoticeKind } from '@/lib/update'

/**
 * A card in the bottom corner: a newer build on this server than the page runs ("update"), or
 * a newer release on GitHub than this server runs ("release", which needs a redeploy).
 */
export function UpdatePrompt() {
  const { notice, waiting, behind } = useUpdateNotices()
  if (notice === 'update' && waiting) {
    const v = waiting.version
    return (
      <Card kind="update" title={v ? `Packetwalk ${versionLabel(v)} is available` : 'A new version of Packetwalk is available'} notesUrl={releaseNotesUrl(v)}>
        You're on {versionLabel(APP_VERSION)}. Updating reloads every open Packetwalk tab.
      </Card>
    )
  }
  if (notice === 'release' && behind) {
    return (
      <Card kind="release" title={`Packetwalk ${versionLabel(behind.version)} is out`} notesUrl={behind.url}>
        This server runs {versionLabel(behind.deployed)}. Redeploy it to get the new release.
      </Card>
    )
  }
  return null
}

function Card({ kind, title, notesUrl, children }: { kind: NoticeKind; title: string; notesUrl: string; children: ReactNode }) {
  return (
    <section
      aria-live="polite"
      aria-label={kind === 'update' ? 'Update available' : 'New release'}
      className="fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))] animate-in space-y-3 rounded-lg border bg-background p-4 text-sm shadow-lg duration-200 fade-in slide-in-from-bottom-2"
    >
      <button
        type="button"
        onClick={() => dismissNotice(kind)}
        className="absolute top-2 right-2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label="Dismiss: don't show this version again"
      >
        <X className="size-4" />
      </button>
      <div className="space-y-1 pr-6">
        <p className="font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">
          {children}{' '}
          <a href={notesUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
            What's new
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </div>
      <div className="flex gap-2">
        {kind === 'update' && (
          <Button size="sm" onClick={updateNow}>
            <RefreshCw aria-hidden />
            Update now
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => remindLater(kind)}>
          {kind === 'update' ? 'Later' : 'Remind me later'}
        </Button>
      </div>
    </section>
  )
}
