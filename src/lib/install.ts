import { useSyncExternalStore } from 'react'

// The browser's own install offer for the PWA. Chrome and Edge fire
// beforeinstallprompt once the app is installable and not yet installed;
// other browsers never do, so there the prompt simply never shows.

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
}

const DISMISSED = 'packetwalk.installDismissed'

let offer: BeforeInstallPromptEvent | undefined
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

// Listen from module load: the event can fire before any component mounts.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault() // our own prompt replaces the browser's mini-infobar
  offer = e as BeforeInstallPromptEvent
  notify()
})
window.addEventListener('appinstalled', () => {
  offer = undefined
  notify()
})

function dismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED) === '1'
  } catch {
    return false
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

/** True while the browser offers to install the app and the user hasn't said "not now". */
export function useCanInstall(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !!offer && !dismissed(),
    () => false,
  )
}

/** Opens the browser's install dialog. The offer can be used once, whatever the answer. */
export async function installApp() {
  const e = offer
  offer = undefined
  notify()
  await e?.prompt()
}

/** Hides the prompt for good; the browser's own install menu still works. */
export function dismissInstall() {
  try {
    localStorage.setItem(DISMISSED, '1')
  } catch {
    // storage blocked: hidden for this page only
  }
  offer = undefined
  notify()
}
