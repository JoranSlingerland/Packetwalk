import { useState, type CSSProperties, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { PinMark } from '@/components/brand'
import { OnlineMark } from '@/components/online-mark'
import { quickOpen } from '@/lib/quick-open'
import { cn } from '@/lib/utils'
import { groupColor, toolGroups, tools } from '../registry'

function QuickOpenBox() {
  const [value, setValue] = useState('')
  const navigate = useNavigate()
  const target = quickOpen(value)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!target) return
    const search = target.params ? `?${new URLSearchParams(target.params)}` : ''
    void navigate(`/${target.slug}${search}`, { state: target.state })
  }

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-2">
      <label htmlFor="quick" className="text-sm font-semibold">
        Paste an address, prefix, host name or list
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="quick"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="10.20.0.0/22, 168.63.129.16, www.microsoft.com…"
          className="h-11 font-mono text-base"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
        />
        <Button type="submit" size="lg" className="h-11" disabled={!target}>
          Open
        </Button>
      </div>
      <p className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
        {target
          ? target.label
          : value.trim()
            ? 'Not an address, prefix or host name.'
            : 'Opens the tool that fits what you paste. From any page, press / for the same box.'}
      </p>
    </form>
  )
}

export default function Home() {
  return (
    <div className="max-w-[120rem] space-y-12">
      <header className="space-y-6">
        <div className="space-y-3">
          <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight sm:text-4xl">
            <PinMark className="h-6 w-auto sm:h-7" />
            Packetwalk
          </h1>
          <p className="max-w-[68ch] leading-relaxed text-muted-foreground">
            Networking tools for Azure work. Everything runs in this browser and nothing you paste leaves it, unless you turn on online lookups, which show
            exactly what they send and where.
          </p>
        </div>
        <QuickOpenBox />
      </header>

      {toolGroups.map((group) => (
        <section key={group} className="space-y-3" style={{ '--group': groupColor[group] } as CSSProperties}>
          <h2 className="flex items-center gap-2.5 text-base font-semibold">
            <span className="h-1 w-5 rounded-full bg-(--group)" aria-hidden />
            {group}
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {tools
              .filter((t) => t.group === group)
              .map((t) => (
                <Link
                  key={t.slug}
                  to={`/${t.slug}`}
                  className={cn(
                    'group/tile rounded-lg border p-4 transition-colors',
                    t.component ? 'border-l-[3px] border-l-(--group) bg-card hover:border-(--group)' : 'border-dashed',
                  )}
                >
                  <span className={cn('flex items-center justify-between gap-2 font-semibold', !t.component && 'text-muted-foreground')}>
                    {t.title}
                    {t.online && <OnlineMark />}
                  </span>
                  <span className="mt-1 block text-sm leading-snug text-muted-foreground">{t.description}</span>
                  {!t.component && <span className="mt-2 block text-xs text-muted-foreground">Planned for v{t.release}</span>}
                </Link>
              ))}
          </div>
        </section>
      ))}
    </div>
  )
}
