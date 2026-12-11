import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router'
import { ArrowUpRight, Menu, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { InstallPrompt } from '@/components/install-prompt'
import { OnlineMark } from '@/components/online-mark'
import { OnlineIndicator } from '@/components/online'
import { ThemePicker } from '@/components/theme-picker'
import { UpdatePrompt } from '@/components/update-prompt'
import { releaseNotesUrl, versionLabel } from '@/core/app/version'
import { APP_COMMIT, APP_VERSION } from '@/lib/update'
import { GitHubMark, PinMark } from '@/components/brand'
import { CommandPalette, Kbd } from '@/components/command-palette'
import { openCommandPalette } from '@/lib/command-palette'
import { useToolArrowKeys } from '@/lib/tool-keys'
import Home from './tools/home/Home'
import { Placeholder } from './tools/placeholder/Placeholder'
import { groupColor, redirects, toolForPath, toolGroups, tools, type ToolRedirect } from './tools/registry'

function Wordmark() {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-md text-[1.05rem] font-bold tracking-tight">
      <PinMark className="h-3.5 w-auto" />
      Packetwalk
    </Link>
  )
}

function Nav() {
  return (
    <nav aria-label="Tools" className="space-y-5 text-sm">
      {toolGroups.map((group) => (
        <div key={group} className="space-y-0.5" style={{ '--group': groupColor[group] } as React.CSSProperties}>
          <p className="flex items-center gap-2 px-2 pb-1 text-xs font-semibold text-muted-foreground">
            <span className="h-0.5 w-3 rounded-full bg-(--group)" aria-hidden />
            {group}
          </p>
          {tools
            .filter((t) => t.group === group)
            .map((t) => (
              <NavLink
                key={t.slug}
                to={`/${t.slug}`}
                className={({ isActive }) =>
                  cn(
                    'relative flex items-center justify-between gap-2 rounded-md py-1.5 pr-2 pl-3 transition-colors hover:bg-accent',
                    'before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-(--group) before:opacity-0',
                    isActive && 'bg-accent font-semibold before:opacity-100',
                    !t.component && 'text-muted-foreground',
                  )
                }
              >
                {t.title}
                {t.online && <OnlineMark />}
              </NavLink>
            ))}
        </div>
      ))}
    </nav>
  )
}

function PaletteButton() {
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      className="flex w-full items-center gap-2 rounded-md border bg-background px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:border-ring/60 hover:text-foreground"
    >
      <Search className="size-4 shrink-0" aria-hidden />
      <span className="flex-1">Go to or paste…</span>
      <Kbd className="text-muted-foreground">/</Kbd>
    </button>
  )
}

/** The running version; links to its release notes. The commit shows on hover. */
function VersionLink() {
  return (
    <a
      href={releaseNotesUrl(APP_VERSION)}
      target="_blank"
      rel="noreferrer"
      title={APP_COMMIT ? `Built from commit ${APP_COMMIT}` : undefined}
      className="-mr-1.5 shrink-0 rounded-md px-1.5 py-1 font-mono text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      {versionLabel(APP_VERSION)}
      <span className="sr-only">: release notes (opens in a new tab)</span>
    </a>
  )
}

function Sidebar() {
  return (
    <div className="flex h-full flex-col gap-5 p-4">
      <div className="space-y-4 px-2 pt-1">
        <div className="flex items-center justify-between gap-2">
          <Wordmark />
          <VersionLink />
        </div>
        <div className="space-y-1.5">
          <PaletteButton />
          {/* Keyboard hint; hidden on touch-only devices, where there is no Alt key. */}
          <p className="flex items-center gap-1 px-0.5 text-xs text-muted-foreground pointer-coarse:hidden">
            <Kbd className="text-muted-foreground">Alt ↑</Kbd>
            <Kbd className="text-muted-foreground">Alt ↓</Kbd>
            <span className="ml-0.5">previous or next tool</span>
          </p>
        </div>
      </div>
      <div className="-mx-1 flex-1 overflow-y-auto px-1">
        <Nav />
      </div>
      <InstallPrompt />
      {/* Two rows, so nothing is squeezed: the lookups switch on its own, then the source link and the theme. */}
      <div className="space-y-1 border-t pt-3">
        <OnlineIndicator />
        <div className="flex items-center justify-between gap-2">
          <a
            href="https://github.com/JoranSlingerland/Packetwalk"
            target="_blank"
            rel="noreferrer"
            className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <GitHubMark className="size-4 shrink-0" />
            <span className="truncate">GitHub</span>
            <ArrowUpRight className="size-3 shrink-0" aria-hidden />
            <span className="sr-only">: Packetwalk source (opens in a new tab)</span>
          </a>
          <ThemePicker />
        </div>
      </div>
    </div>
  )
}

/** Below lg the sidebar becomes a drawer behind a menu button: a native modal dialog, so focus stays inside and Escape closes it. */
function MobileNav() {
  const location = useLocation()
  const tool = toolForPath(location.pathname)
  // The menu is open for the page it was opened on: following a link closes it.
  const [openOn, setOpenOn] = useState<string>()
  const open = openOn === location.pathname
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = dialog.current
    if (open && !d?.open) d?.showModal()
    if (!open && d?.open) d.close()
  }, [open])

  // Widening past the breakpoint hides the drawer; close it so the page isn't left inert.
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 64rem)')
    const onChange = () => wide.matches && dialog.current?.close()
    wide.addEventListener('change', onChange)
    return () => wide.removeEventListener('change', onChange)
  }, [])

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/90 px-3 backdrop-blur lg:hidden">
        <button
          type="button"
          onClick={() => setOpenOn(location.pathname)}
          className="rounded-md p-2 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label="Open the tool menu"
          aria-expanded={open}
        >
          <Menu className="size-5" />
        </button>
        <Wordmark />
        {tool && <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{tool.title}</span>}
        <button
          type="button"
          onClick={openCommandPalette}
          className="ml-auto rounded-md p-2 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label="Go to a tool or paste a value"
        >
          <Search className="size-5" />
        </button>
      </header>
      {/* A click on the dialog itself, not its content, is a click on the backdrop. Keyboard users close it with Escape, built into <dialog>. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        ref={dialog}
        aria-label="Tools"
        onClose={() => setOpenOn(undefined)}
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="fixed inset-y-0 left-0 m-0 h-svh max-h-none w-[min(20rem,85vw)] max-w-none border-0 border-r bg-sidebar p-0 text-foreground shadow-xl backdrop:bg-black/50 open:animate-in open:duration-200 open:slide-in-from-left lg:hidden"
      >
        <div className="relative h-full">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="absolute top-3 right-3 rounded-md p-2 hover:bg-accent"
            aria-label="Close the tool menu"
            autoFocus
          >
            <X className="size-5" />
          </button>
          <Sidebar />
        </div>
      </dialog>
    </>
  )
}

function Layout() {
  useToolArrowKeys()
  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-svh border-r bg-sidebar lg:block">
        <Sidebar />
      </aside>
      <MobileNav />
      <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-9 2xl:px-14">
        <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
      <CommandPalette />
      <UpdatePrompt />
    </div>
  )
}

/** An old tool address: on to the tool that took it over, with its query string and state. */
function Redirect({ redirect }: { redirect: ToolRedirect }) {
  const { search, state, hash } = useLocation()
  const old = new URLSearchParams(search)
  const mapped = redirect.map?.(old)
  const query = (mapped?.params ?? old).toString()
  return <Navigate replace to={{ pathname: `/${mapped?.to ?? redirect.to}`, search: query ? `?${query}` : '', hash }} state={state} />
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        {tools.map((t) => (
          <Route key={t.slug} path={t.slug} element={t.component ? <t.component /> : <Placeholder tool={t} />} />
        ))}
        {redirects.map((r) => (
          <Route key={r.from} path={r.from} element={<Redirect redirect={r} />} />
        ))}
        <Route path="*" element={<p>Unknown page.</p>} />
      </Route>
    </Routes>
  )
}
