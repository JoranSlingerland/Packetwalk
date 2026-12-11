import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { Database, FileUp, Trash2, Upload } from 'lucide-react'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { asText, importFile, type ImportedFile, type QueryFile, type Row } from '@/core/imports'
import { forgetImports, removeImport, saveImports, useImports } from '@/lib/import-store'
import { timeAgo } from '@/lib/time'
import { cn } from '@/lib/utils'
import { QUERIES } from '../queries/library'

/** The synthetic estate's exports, loaded only when asked for. */
const SAMPLES = import.meta.glob<string>('/tests/corpus/estate/exports/*.json', { query: '?raw', import: 'default' })

interface Outcome {
  name: string
  ok: boolean
  message: string
}

const PREVIEW_ROWS = 8

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

function cellText(v: unknown) {
  const s = asText(v)
  return s.length > 80 ? `${s.slice(0, 79)}…` : s
}

function Preview({ query, rows }: { query: QueryFile; rows: Row[] }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">
        First {Math.min(PREVIEW_ROWS, rows.length)} of {rows.length} rows
      </summary>
      <div className="mt-2 overflow-x-auto rounded-md border">
        <table className="w-full font-mono">
          <thead className="bg-muted/50 text-left text-muted-foreground">
            <tr>
              {query.columns.map((c) => (
                <th key={c} className="px-2 py-1 font-normal whitespace-nowrap">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, PREVIEW_ROWS).map((r, i) => (
              <tr key={i} className="border-t align-top">
                {query.columns.map((c) => (
                  <td key={c} className="px-2 py-1 whitespace-nowrap">
                    {cellText(r[c])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function DatasetCard({ query, files }: { query: QueryFile; files: ImportedFile[] }) {
  const rows = files.flatMap((f) => f.rows)
  const warnings = files.flatMap((f) => f.warnings.map((w) => ({ ...w, file: f.name })))
  return (
    <article className="min-w-0 space-y-2.5 rounded-lg border bg-card/40 p-4" aria-label={query.title}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">{query.title}</h3>
        <span className="text-sm text-muted-foreground">
          {count(rows.length, 'row')}
          {files.length > 1 && ` from ${files.length} files`}
        </span>
      </header>
      <ul className="space-y-1 text-sm">
        {files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono break-all">{f.name}</span>
            <Badge variant="secondary" className="font-normal uppercase">
              {f.format}
            </Badge>
            <span className="text-muted-foreground">
              {count(f.rows.length, 'row')} · {timeAgo(f.importedAt)}
            </span>
            {f.warnings.length > 0 && <span className="text-amber-700 dark:text-amber-400">{count(f.warnings.length, 'warning')}</span>}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ml-auto size-7 text-muted-foreground"
              onClick={() => void removeImport(f.id)}
              aria-label={`Remove ${f.name}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      {warnings.length > 0 && (
        <ul className="max-h-32 space-y-0.5 overflow-auto text-xs text-amber-700 dark:text-amber-400">
          {warnings.slice(0, 50).map((w, i) => (
            <li key={i}>
              {w.file}
              {w.row !== undefined && `, row ${w.row}`}: {w.message}
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && <Preview query={query} rows={rows} />}
    </article>
  )
}

export default function Imports() {
  const { files, loading, error } = useImports()
  const [outcomes, setOutcomes] = useState<Outcome[]>([])
  const [pasted, setPasted] = useState('')
  const [dragging, setDragging] = useState(false)
  const [confirmForget, setConfirmForget] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  const take = async (inputs: { name: string; text: string }[]) => {
    const results = inputs.map((i) => ({ name: i.name, result: importFile(i.name, i.text, QUERIES) }))
    const good = results.flatMap((r) => ('file' in r.result ? [r.result.file] : []))
    await saveImports(good)
    setOutcomes(
      results.map(({ name, result }): Outcome => {
        if ('error' in result) return { name, ok: false, message: result.error }
        const { file } = result
        const title = QUERIES.find((q) => q.id === file.queryId)!.title
        const warned = file.warnings.length ? `, ${count(file.warnings.length, 'warning')}` : ''
        return { name, ok: true, message: `${title}, ${count(file.rows.length, 'row')}${warned}` }
      }),
    )
  }

  const takeFiles = async (list: FileList | null) => {
    if (!list?.length) return
    await take(await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() }))))
  }

  const loadSamples = async () =>
    take(await Promise.all(Object.entries(SAMPLES).map(async ([path, load]) => ({ name: `sample: ${path.split('/').pop()!}`, text: await load() }))))

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void takeFiles(e.dataTransfer.files)
  }

  const byQuery = QUERIES.map((q) => ({ query: q, files: files.filter((f) => f.queryId === q.id) }))
  const present = byQuery.filter((d) => d.files.length)
  const absent = byQuery.filter((d) => !d.files.length)

  return (
    <ToolPage
      title="Imported data"
      description="Bring in the results of the Resource Graph queries. Packetwalk recognizes each file by its columns and keeps it in this browser only (IndexedDB); nothing is uploaded."
    >
      <Section title="Add results">
        <div
          className={cn(
            'flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center text-sm transition-colors',
            dragging ? 'border-(--group) bg-accent/40' : 'border-border',
          )}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <Upload className="size-6 text-muted-foreground" aria-hidden />
          <p>
            Drop result files here: JSON from <span className="font-mono">az graph query</span>, or the CSV download from Resource Graph Explorer. Several at
            once is fine.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => picker.current?.click()}>
              <FileUp />
              Choose files
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => void loadSamples()}>
              <Database />
              Load the sample estate
            </Button>
          </div>
          <input
            ref={picker}
            type="file"
            multiple
            accept=".json,.csv,.txt,application/json,text/csv"
            className="sr-only"
            tabIndex={-1}
            aria-label="Result files"
            onChange={(e) => {
              void takeFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (pasted.trim()) void take([{ name: 'pasted', text: pasted }]).then(() => setPasted(''))
          }}
        >
          <Textarea
            aria-label="Paste a result"
            placeholder="…or paste a result here"
            className="min-h-20 font-mono text-xs"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            spellCheck={false}
          />
          <Button type="submit" variant="outline" size="sm" disabled={!pasted.trim()}>
            Import pasted text
          </Button>
        </form>
        {outcomes.length > 0 && (
          <ul className="space-y-1 text-sm" aria-live="polite">
            {outcomes.map((o, i) => (
              <li key={i} className={cn(!o.ok && 'text-destructive')}>
                <span className="font-mono">{o.name}</span>: {o.message}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="In this browser"
        actions={
          files.length > 0 && (
            <Button
              type="button"
              variant={confirmForget ? 'destructive' : 'outline'}
              size="sm"
              onBlur={() => setConfirmForget(false)}
              onClick={() => {
                if (!confirmForget) return setConfirmForget(true)
                setConfirmForget(false)
                setOutcomes([])
                void forgetImports()
              }}
            >
              <Trash2 />
              {confirmForget ? `Click again to forget ${count(files.length, 'file')}` : 'Forget everything'}
            </Button>
          )
        }
      >
        {error && <ErrorText>Could not read the browser database: {error}</ErrorText>}
        {!loading && !files.length && !error && <Muted>Nothing imported yet.</Muted>}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 2xl:grid-cols-2">
          {present.map((d) => (
            <DatasetCard key={d.query.id} query={d.query} files={d.files} />
          ))}
        </div>
        {present.length > 0 && absent.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Not imported yet:{' '}
            {absent.map((d, i) => (
              <span key={d.query.id}>
                {i > 0 && ', '}
                <Link to={`/queries#${d.query.id}`} className="hover:text-foreground hover:underline">
                  {d.query.title}
                </Link>
              </span>
            ))}
          </p>
        )}
      </Section>
    </ToolPage>
  )
}
