import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark' | 'system'
export const THEMES: Theme[] = ['light', 'dark', 'system']

const KEY = 'packetwalk.theme'
const EVENT = 'packetwalk:theme'
const dark = () => window.matchMedia('(prefers-color-scheme: dark)')

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

function apply() {
  const t = read()
  const isDark = t === 'dark' || (t === 'system' && dark().matches)
  document.documentElement.classList.toggle('dark', isDark)
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light'
}

/** Call once at start-up: applies the saved choice and follows the OS while on "system". */
export function initTheme() {
  apply()
  dark().addEventListener('change', apply)
  window.addEventListener('storage', (e) => e.key === KEY && apply()) // other tabs
  window.addEventListener(EVENT, apply)
}

export function setTheme(t: Theme) {
  try {
    if (t === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, t)
  } catch {
    // storage blocked: the choice lasts for this page only
    document.documentElement.classList.toggle('dark', t === 'dark' || (t === 'system' && dark().matches))
  }
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export const useTheme = (): Theme => useSyncExternalStore(subscribe, read, () => 'system')
