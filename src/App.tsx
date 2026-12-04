import { Suspense } from 'react'
import { NavLink, Outlet, Route, Routes } from 'react-router'
import { cn } from '@/lib/utils'
import { OnlineIndicator } from '@/components/online'
import Home from './tools/home/Home'
import { Placeholder } from './tools/placeholder/Placeholder'
import { toolGroups, tools } from './tools/registry'

function Layout() {
  return (
    <div className="flex min-h-svh">
      <nav className="bg-muted/40 flex w-60 shrink-0 flex-col gap-6 border-r p-4 text-sm">
        <NavLink to="/" className="block text-base font-semibold">
          Packetwalk
        </NavLink>
        {toolGroups.map((group) => (
          <div key={group} className="space-y-1">
            <p className="text-muted-foreground px-2 text-xs font-medium uppercase tracking-wide">{group}</p>
            {tools
              .filter((t) => t.group === group)
              .map((t) => (
                <NavLink
                  key={t.slug}
                  to={`/${t.slug}`}
                  className={({ isActive }) =>
                    cn(
                      'hover:bg-accent block rounded-md px-2 py-1',
                      isActive && 'bg-accent font-medium',
                      !t.component && 'text-muted-foreground',
                    )
                  }
                >
                  {t.title}
                </NavLink>
              ))}
          </div>
        ))}
        <div className="mt-auto border-t pt-3">
          <OnlineIndicator />
        </div>
      </nav>
      <main className="flex-1 p-8">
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
