import { CopyButton } from '@/components/copy-button'
import { Muted, Section, ToolPage } from '@/components/tool-page'
import { Badge } from '@/components/ui/badge'
import type { QueryFile } from '@/core/imports'
import { cliCommand, QUERIES } from './library'

/** Every query as one shell script that writes a JSON file per query. */
const allAsScript = () => ['az extension add --name resource-graph --upgrade', ...QUERIES.map(cliCommand)].join('\n')

function QueryCard({ q }: { q: QueryFile }) {
  return (
    <article id={q.id} className="min-w-0 scroll-mt-4 space-y-2.5 rounded-lg border bg-card/40 p-4">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold">{q.title}</h3>
          {q.feeds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              Feeds
              {q.feeds.map((f) => (
                <Badge key={f} variant="secondary" className="font-normal">
                  {f}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={q.query} label="Copy query" />
          <CopyButton text={cliCommand(q)} label="Copy CLI command" />
        </div>
      </header>
      {q.notes.map((n) => (
        <Muted key={n}>{n}</Muted>
      ))}
      <pre className="max-h-72 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed" aria-label={`${q.title} query`}>
        {q.query}
      </pre>
      <p className="text-xs text-muted-foreground">
        {q.table !== 'resources' && (
          <>
            Reads the <span className="font-mono text-foreground">{q.table}</span> table.{' '}
          </>
        )}
        Columns: <span className="font-mono break-words">{q.columns.join(', ')}</span>
      </p>
    </article>
  )
}

export default function QueryLibrary() {
  return (
    <ToolPage
      title="Resource Graph queries"
      description="Queries that read the shape of an Azure estate: VNets, peerings, NSGs, routes, NICs, private endpoints and DNS, gateways and firewalls. Run them yourself; Packetwalk never connects to Azure."
    >
      <Section title="How to run them">
        <ul className="max-w-[80ch] list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
          <li>
            <span className="font-medium">In the portal:</span> open Resource Graph Explorer, paste a query, run it and download the results.
          </li>
          <li>
            <span className="font-medium">With the Azure CLI:</span> each card's CLI command writes the result to a JSON file. It needs the resource-graph
            extension once (<span className="font-mono">az extension add --name resource-graph</span>) and reads every subscription you can see; add{' '}
            <span className="font-mono">--subscriptions</span> or <span className="font-mono">--management-groups</span> to narrow it.{' '}
            <span className="font-mono">--first 1000</span> is the most one call returns; a bigger estate needs <span className="font-mono">--skip-token</span>{' '}
            for the next page.
          </li>
          <li>Only resource properties are read: names, addresses, rules and links. No secrets, keys or data from inside the resources.</li>
        </ul>
      </Section>

      <Section title={`${QUERIES.length} queries`} actions={<CopyButton text={allAsScript()} label="Copy all as a CLI script" />}>
        <nav aria-label="Queries" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {QUERIES.map((q) => (
            <a key={q.id} href={`#${q.id}`} className="text-muted-foreground hover:text-foreground hover:underline">
              {q.title}
            </a>
          ))}
        </nav>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 2xl:grid-cols-2">
          {QUERIES.map((q) => (
            <QueryCard key={q.id} q={q} />
          ))}
        </div>
      </Section>
    </ToolPage>
  )
}
