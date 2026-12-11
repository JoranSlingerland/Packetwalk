import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'
import { isBehind, parseUpdateChoice, parseVersionFile, shouldOffer, SNOOZE_MS, type UpdateChoice } from '@/core/app/version'
import { api, onlineLookupsOn, subscribeOnlineLookups } from '@/lib/online'

// The running version, and two kinds of notice about newer ones.
//
// "update": this server has a newer build than the page runs. The service worker finds it: the
// browser checks /sw.js on each visit, and this module asks again every half hour and whenever the
// tab comes back into view. The new worker downloads the release in the background and waits; we
// read /version.json to name it. "Update now" tells the waiting worker to take over, and every
// open Packetwalk tab reloads onto the new build together. A dismissed release loads the next time
// Packetwalk is opened fresh.
//
// "release": GitHub has a newer release than this server runs, so the deployment needs a redeploy.
// The lookup server asks GitHub (at most every 6 hours), so this only runs with online lookups on.
//
// Either can be put off for a few hours ("Later") or dismissed for that version.

export const APP_VERSION = import.meta.env.APP_VERSION
export const APP_COMMIT = import.meta.env.APP_COMMIT

export type NoticeKind = 'update' | 'release'

const CHOICE_KEYS: Record<NoticeKind, string> = { update: 'packetwalk.update', release: 'packetwalk.release' }
const SW_CHECK_EVERY_MS = 30 * 60 * 1000
const SW_MIN_CHECK_GAP_MS = 5 * 60 * 1000
const RELEASE_CHECK_EVERY_MS = 6 * 60 * 60 * 1000

interface State {
  /** A newer build is installed and waiting; its version from /version.json, "" if unknown. */
  waiting?: { version: string }
  /** The latest release on GitHub, when this server runs an older one. */
  behind?: { version: string; url: string; deployed: string }
  /** Which notice is on screen. The update comes first: it may well bring the release with it. */
  notice: NoticeKind | null
}

let state: State = { notice: null }
let applyUpdate: ((reload?: boolean) => Promise<void>) | undefined
let snoozeTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function set(next: Partial<State>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

function readChoice(kind: NoticeKind): UpdateChoice {
  try {
    return parseUpdateChoice(localStorage.getItem(CHOICE_KEYS[kind]))
  } catch {
    return {}
  }
}

function writeChoice(kind: NoticeKind, choice: UpdateChoice) {
  try {
    localStorage.setItem(CHOICE_KEYS[kind], JSON.stringify(choice))
  } catch {
    // storage blocked: the choice holds for this page only
  }
}

/** Picks the notice to show from the stored choices; when one is snoozed, looks again as that runs out. */
function reconsider() {
  clearTimeout(snoozeTimer)
  const now = Date.now()
  const candidates: [NoticeKind, string | undefined][] = [
    ['update', state.waiting?.version],
    ['release', state.behind?.version],
  ]
  let notice: NoticeKind | null = null
  let wakeAt = Infinity
  for (const [kind, version] of candidates) {
    if (version === undefined) continue
    const choice = readChoice(kind)
    if (notice === null && shouldOffer(version, choice, now)) notice = kind
    if (choice.snoozedUntil !== undefined && choice.snoozedUntil > now) wakeAt = Math.min(wakeAt, choice.snoozedUntil)
  }
  set({ notice })
  if (wakeAt !== Infinity) snoozeTimer = setTimeout(reconsider, wakeAt - now + 1000)
}

/** The version this server has deployed now, from /version.json; "" if it can't be read. */
async function deployedVersion(): Promise<string> {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' })
    if (!res.ok) return ''
    return parseVersionFile(await res.json())?.version ?? ''
  } catch {
    return ''
  }
}

async function onWaiting() {
  set({ waiting: { version: await deployedVersion() } })
  reconsider()
}

let releaseCheck: Promise<void> | undefined

/** Asks the lookup server for GitHub's latest release, if online lookups are on. Any failure is quiet. */
function checkRelease() {
  if (!onlineLookupsOn() || releaseCheck) return
  releaseCheck = (async () => {
    try {
      const [latest, deployed] = await Promise.all([api.release(), deployedVersion()])
      // Compare with what the server runs now, which may be newer than this page.
      const running = deployed || APP_VERSION
      if (latest.version && latest.url && isBehind(running, latest.version)) {
        set({ behind: { version: latest.version, url: latest.url, deployed: running } })
      } else {
        set({ behind: undefined })
      }
      reconsider()
    } catch {
      // no lookup server, the check turned off there, or GitHub unreachable: say nothing
    } finally {
      releaseCheck = undefined
    }
  })()
}

/** Registers the service worker and starts looking for new builds and releases. Call once, at startup. */
export function startUpdateChecks() {
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh: () => void onWaiting(),
    onRegisteredSW(_url, registration) {
      if (!registration) return
      let lastCheck = Date.now()
      const check = () => {
        if (!navigator.onLine || Date.now() - lastCheck < SW_MIN_CHECK_GAP_MS) return
        lastCheck = Date.now()
        registration.update().catch(() => {
          // offline or the server is down: try again next time
        })
      }
      setInterval(check, SW_CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })

  checkRelease()
  setInterval(checkRelease, RELEASE_CHECK_EVERY_MS)
  subscribeOnlineLookups(() => {
    if (onlineLookupsOn()) checkRelease()
    else if (state.behind) {
      set({ behind: undefined })
      reconsider()
    }
  })

  // A choice made in another tab applies here too.
  window.addEventListener('storage', (e) => {
    if (e.key === CHOICE_KEYS.update || e.key === CHOICE_KEYS.release) reconsider()
  })
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

/** The notices: which one is on screen, the waiting build, and the release this server is behind. */
export function useUpdateNotices(): State {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  )
}

/** Moves to the waiting build: every open tab reloads onto it. */
export function updateNow() {
  set({ notice: null })
  void applyUpdate?.(true)
}

/** Hides that notice for a few hours, in every tab. */
export function remindLater(kind: NoticeKind) {
  writeChoice(kind, { ...readChoice(kind), snoozedUntil: Date.now() + SNOOZE_MS })
  reconsider()
}

/** Stops showing that notice for this version; a later one is shown again. */
export function dismissNotice(kind: NoticeKind) {
  const version = kind === 'update' ? state.waiting?.version : state.behind?.version
  writeChoice(kind, { dismissed: version ?? '' })
  reconsider()
}
