import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router'
import { Menu, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { OnlineIndicator } from '@/components/online'
import { PinMark } from '@/components/brand'
import Home from './tools/home/Home'
import { Placeholder } from './tools/placeholder/Placeholder'
import { groupColor, toolForPath, toolGroups, tools } from './tools/registry'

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
          <p className="text-muted-foreground flex items-center gap-2 px-2 pb-1 text-xs font-semibold">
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
                    'hover:bg-accent relative block rounded-md py-1.5 pr-2 pl-3 transition-colors',
                    'before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-(--group) before:opacity-0',
                    isActive && 'bg-accent font-semibold before:opacity-100',
                    !t.component && 'text-muted-foreground',
                  )
                }
              >
                {t.title}
              </NavLink>
            ))}
        </div>
      ))}
    </nav>
  )
}

function Sidebar() {
  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <div className="px-2 pt-1">
        <Wordmark />
      </div>
      <div className="-mx-1 flex-1 overflow-y-auto px-1">
        <Nav />
      </div>
      <div className="border-t pt-3">
        <OnlineIndicator />
      </div>
    </div>
  )
}

/** Below lg the sidebar becomes a drawer behind a menu button. */
function MobileNav() {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const tool = toolForPath(location.pathname)

  useEffect(() => setOpen(false), [location.pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open])

  return (
    <>
      <header className="bg-background/90 sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-3 backdrop-blur lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="hover:bg-accent focus-visible:ring-ring/50 rounded-md p-2 outline-none focus-visible:ring-[3px]"
          aria-label="Open the tool menu"
          aria-expanded={open}
        >
          <Menu className="size-5" />
        </button>
        <Wordmark />
        {tool && <span className="text-muted-foreground truncate text-sm">{tool.title}</span>}
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Tools">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="bg-sidebar animate-in slide-in-from-left absolute inset-y-0 left-0 w-[min(20rem,85vw)] border-r shadow-xl duration-200">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="hover:bg-accent absolute top-3 right-3 rounded-md p-2"
              aria-label="Close the tool menu"
              autoFocus
            >
              <X className="size-5" />
            </button>
            <Sidebar />
          </div>
        </div>
      )}
    </>
  )
}

function Layout() {
  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="bg-sidebar sticky top-0 hidden h-svh border-r lg:block">
        <Sidebar />
      </aside>
      <MobileNav />
      <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-9 2xl:px-14">
        <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        {tools.map((t) => (
          <Route key={t.slug} path={t.slug} element={t.component ? <t.component /> : <Placeholder tool={t} />} />
        ))}
        <Route path="*" element={<p>Unknown page.</p>} />
      </Route>
    </Routes>
  )
}
