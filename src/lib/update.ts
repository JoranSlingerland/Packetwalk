import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'
import { parseUpdateChoice, parseVersionFile, shouldOffer, SNOOZE_MS, type UpdateChoice } from '@/core/app/version'

// The running version, and the offer to move to a newer one.
//
// The service worker finds a new release: the browser checks /sw.js on each visit, and this
// module asks again every half hour and whenever the tab comes back into view. The new worker
// downloads the release in the background and waits. We then read /version.json to name it and
// offer it: "Update now" tells the waiting worker to take over, and every open Packetwalk tab
// reloads onto the new build together. "Later" asks again in a few hours; "dismiss" stops asking
// about that version, which then loads the next time Packetwalk is opened fresh.

export const APP_VERSION = import.meta.env.APP_VERSION
export const APP_COMMIT = import.meta.env.APP_COMMIT

const CHOICE_KEY = 'packetwalk.update'
const CHECK_EVERY_MS = 30 * 60 * 1000
const MIN_CHECK_GAP_MS = 5 * 60 * 1000

interface State {
  /** A newer release is installed and waiting. */
  waiting: boolean
  /** Its version from /version.json; "" until read, or when it can't be. */
  available: string
  /** The offer is on screen. */
  visible: boolean
}

let state: State = { waiting: false, available: '', visible: false }
let applyUpdate: ((reload?: boolean) => Promise<void>) | undefined
let snoozeTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function set(next: Partial<State>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

function readChoice(): UpdateChoice {
  try {
    return parseUpdateChoice(localStorage.getItem(CHOICE_KEY))
  } catch {
    return {}
  }
}

function writeChoice(choice: UpdateChoice) {
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice))
  } catch {
    // storage blocked: the choice holds for this page only
  }
}

/** Shows the offer unless the stored choice says not to; if snoozed, looks again when that runs out. */
function reconsider() {
  clearTimeout(snoozeTimer)
  if (!state.waiting) return
  const choice = readChoice()
  const now = Date.now()
  set({ visible: shouldOffer(state.available, choice, now) })
  if (choice.snoozedUntil !== undefined && now < choice.snoozedUntil) {
    snoozeTimer = setTimeout(reconsider, choice.snoozedUntil - now + 1000)
  }
}

async function readAvailableVersion(): Promise<string> {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' })
    if (!res.ok) return ''
    return parseVersionFile(await res.json())?.version ?? ''
  } catch {
    return ''
  }
}

async function onWaiting() {
  set({ waiting: true, available: await readAvailableVersion() })
  reconsider()
}

/** Registers the service worker and starts looking for new releases. Call once, at startup. */
export function startUpdateChecks() {
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh: () => void onWaiting(),
    onRegisteredSW(_url, registration) {
      if (!registration) return
      let lastCheck = Date.now()
      const check = () => {
        if (!navigator.onLine || Date.now() - lastCheck < MIN_CHECK_GAP_MS) return
        lastCheck = Date.now()
        registration.update().catch(() => {
          // offline or the server is down: try again next time
        })
      }
      setInterval(check, CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })
  // A choice made in another tab applies here too.
  window.addEventListener('storage', (e) => {
    if (e.key === CHOICE_KEY) reconsider()
  })
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

/** The update offer: whether to show it, and the version on offer ("" if unknown). */
export function useUpdateOffer(): { visible: boolean; available: string } {
  const s = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  )
  return { visible: s.visible, available: s.available }
}

/** Moves to the waiting release: every open tab reloads onto it. */
export function updateNow() {
  set({ visible: false })
  void applyUpdate?.(true)
}

/** Hides the offer for a few hours, in every tab. */
export function updateLater() {
  writeChoice({ ...readChoice(), snoozedUntil: Date.now() + SNOOZE_MS })
  reconsider()
}

/** Stops offering this version; a later release is offered again. */
export function dismissUpdate() {
  writeChoice({ dismissed: state.available })
  reconsider()
}
