import { Link } from 'react-router'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { toolGroups, tools } from '../registry'

export default function Home() {
  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Packetwalk</h1>
        <p className="text-muted-foreground">
          Networking tools for Azure work. Everything runs in this browser and nothing you paste leaves it, unless you turn on online lookups (DNS trace, IP location and reputation), which say exactly what they send where.
        </p>
      </div>
      {toolGroups.map((group) => (
        <section key={group} className="space-y-3">
          <h2 className="text-muted-foreground text-sm font-medium uppercase tracking-wide">{group}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools
              .filter((t) => t.group === group)
              .map((t) => (
                <Link key={t.slug} to={`/${t.slug}`} className="rounded-xl focus-visible:outline-2">
                  <Card className={t.component ? 'hover:bg-accent h-full transition-colors' : 'h-full opacity-60'}>
                    <CardHeader>
                      <CardTitle>{t.title}</CardTitle>
                      <CardDescription>{t.description}</CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
          </div>
        </section>
      ))}
    </div>
  )
}
