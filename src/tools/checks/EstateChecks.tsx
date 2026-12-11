import { useMemo } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CheckCircle2, CircleSlash, Info, XCircle } from 'lucide-react'
import { Muted, Section, ToolPage } from '@/components/tool-page'
import { buildEstate, runChecks, type Area, type CheckResult, type Severity } from '@/core/checks'
import { useImports } from '@/lib/import-store'
import { cn } from '@/lib/utils'
import { QUERIES } from '../queries/library'

const AREAS: Area[] = ['Addressing', 'Peering', 'Routing', 'NSGs', 'Private DNS']

const SEVERITY: Record<Severity, { icon: typeof XCircle; className: string; label: string }> = {
  error: { icon: XCircle, className: 'text-destructive', label: 'Error' },
  warning: { icon: AlertTriangle, className: 'text-amber-700 dark:text-amber-400', label: 'Warning' },
  info: { icon: Info, className: 'text-muted-foreground', label: 'Note' },
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

const titleOf = (id: string) => QUERIES.find((q) => q.id === id)?.title ?? id

function QueryLinks({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && ', '}
          <Link to={`/queries#${id}`} className="underline-offset-2 hover:text-foreground hover:underline">
            {titleOf(id)}
          </Link>
        </span>
      ))}
    </>
  )
}

function Status({ r }: { r: CheckResult }) {
  if (r.missing.length)
    return (
      <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <CircleSlash className="size-4" aria-hidden />
        Skipped
      </span>
    )
  if (!r.findings.length)
    return (
      <span className="flex items-center gap-1.5 text-sm text-pair-green">
        <CheckCircle2 className="size-4" aria-hidden />
        Passed
      </span>
    )
  const n = (s: Severity) => r.findings.filter((f) => f.severity === s).length
  const worst = SEVERITY[r.findings[0]!.severity]
  return (
    <span className={cn('flex items-center gap-1.5 text-sm', worst.className)}>
      <worst.icon className="size-4" aria-hidden />
      {[n('error') && plural(n('error'), 'error'), n('warning') && plural(n('warning'), 'warning'), n('info') && plural(n('info'), 'note')]
        .filter(Boolean)
        .join(', ')}
    </span>
  )
}

function CheckCard({ r }: { r: CheckResult }) {
  return (
    <article className="min-w-0 space-y-2 rounded-lg border bg-card/40 p-4" aria-label={r.check.title}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">{r.check.title}</h3>
        <Status r={r} />
      </header>
      <p className="max-w-[90ch] text-xs leading-relaxed text-muted-foreground">{r.check.about}</p>
      {r.missing.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Needs: <QueryLinks ids={r.missing} />. Import {r.missing.length === 1 ? 'it' : 'them'} on the{' '}
          <Link to="/imports" className="underline underline-offset-2 hover:text-foreground">
            Imported data
          </Link>{' '}
          page.
        </p>
      ) : (
        <>
          {r.findings.length > 0 && (
            <ul className="space-y-1.5 text-sm">
              {r.findings.map((f, i) => {
                const s = SEVERITY[f.severity]
                return (
                  <li key={i} className="flex gap-2">
                    <s.icon className={cn('mt-0.5 size-4 shrink-0', s.className)} aria-label={s.label} />
                    <span>{f.message}</span>
                  </li>
                )
              })}
            </ul>
          )}
          {r.notCovered.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Not covered without: <QueryLinks ids={r.notCovered} />.
            </p>
          )}
        </>
      )}
    </article>
  )
}

export default function EstateChecks() {
  const { files, loading, error } = useImports()
  const estate = useMemo(() => buildEstate(files), [files])
  const results = useMemo(() => runChecks(estate), [estate])
  const ran = results.filter((r) => !r.missing.length)
  const findings = ran.flatMap((r) => r.findings)
  const count = (s: Severity) => findings.filter((f) => f.severity === s).length

  return (
    <ToolPage
      title="Estate checks"
      description="Findings from the Azure config you imported: each names the resources and the reason. Checks only read the imports in this browser; a check without the imports it needs is skipped, not passed."
    >
      {error && <p className="text-sm text-destructive">Could not read the browser database: {error}</p>}
      {!loading && !files.length ? (
        <Muted>
          Nothing imported yet. Run the{' '}
          <Link to="/queries" className="underline underline-offset-2 hover:text-foreground">
            Resource Graph queries
          </Link>{' '}
          and bring the results in on the{' '}
          <Link to="/imports" className="underline underline-offset-2 hover:text-foreground">
            Imported data
          </Link>{' '}
          page, or load the sample estate there.
        </Muted>
      ) : (
        !loading && (
          <>
            <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-live="polite">
              <span className={SEVERITY.error.className}>{plural(count('error'), 'error')}</span>
              <span className={SEVERITY.warning.className}>{plural(count('warning'), 'warning')}</span>
              {count('info') > 0 && <span className="text-muted-foreground">{plural(count('info'), 'note')}</span>}
              <span className="text-muted-foreground">
                {ran.filter((r) => !r.findings.some((f) => f.severity !== 'info')).length} of {results.length} checks passed
                {results.length > ran.length && `, ${results.length - ran.length} skipped`}
              </span>
            </p>
            {estate.problems.length > 0 && (
              <Section title="Values that could not be read">
                <ul className="space-y-0.5 text-sm text-amber-700 dark:text-amber-400">
                  {estate.problems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </Section>
            )}
            {AREAS.map((area) => (
              <Section key={area} title={area}>
                <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 2xl:grid-cols-2">
                  {results
                    .filter((r) => r.check.area === area)
                    .map((r) => (
                      <CheckCard key={r.check.id} r={r} />
                    ))}
                </div>
              </Section>
            ))}
          </>
        )
      )}
    </ToolPage>
  )
}
