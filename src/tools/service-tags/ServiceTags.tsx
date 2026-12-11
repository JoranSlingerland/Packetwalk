import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { Link } from 'react-router'
import { CopyButton } from '@/components/copy-button'
import { CallLog } from '@/components/online'
import { ErrorText, FactList, Muted, Section, ToolPage } from '@/components/tool-page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  compareEditions,
  findTag,
  prefixList,
  queryTags,
  readServiceTagsFile,
  serviceTagData,
  type ServiceTag,
  type ServiceTagData,
  type TagHit,
} from '@/core/azure/service-tags'
import type { CallRecord } from '@/core/online/api'
import { formatCidr } from '@/core/ip'
import { api, useOnlineLookups } from '@/lib/online'
import { forgetServiceTags, saveServiceTags, useStoredServiceTags, type StoredServiceTags } from '@/lib/service-tag-store'
import { timeAgo } from '@/lib/time'
import { useUrlState } from '@/lib/use-url-state'
import { cn } from '@/lib/utils'
import { useRequest } from '@/lib/use-request'
import { Pending, Spinner } from '@/components/pending'

const MAX_ROWS = 200
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const DOWNLOAD_PAGE = 'https://www.microsoft.com/en-us/download/details.aspx?id=56519'

function Source({ stored, onForget }: { stored: StoredServiceTags; onForget: () => void }) {
  const feed = stored.file.feeds[0]
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border bg-card/40 p-4">
      <FactList
        rows={[
          ['List', feed?.title ?? 'Azure service tags'],
          ['Version', `${feed?.version ?? '?'}, published ${feed?.published ?? '?'}`],
          ['From', stored.source.kind === 'server' ? `the lookup server, downloaded ${timeAgo(stored.file.fetched)}` : stored.source.name],
          ['Tags', `${count(stored.file.tags.length, 'tag')}, ${count(stored.file.prefixes.length, 'prefix', 'prefixes')}`],
        ]}
      />
      <Button variant="outline" size="sm" onClick={onForget}>
        Forget the list
      </Button>
    </div>
  )
}

function Loader({ hasList, onLoaded }: { hasList: boolean; onLoaded: (calls?: CallRecord[]) => void }) {
  const online = useOnlineLookups()
  const request = useRequest<void>()
  const [error, setError] = useState<string>()
  const busy = request.busy
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const download = async () => {
    setError(undefined)
    await request.run(async (signal) => {
      const r = await api.serviceTags(signal)
      await saveServiceTags({ file: r.file, source: { kind: 'server' }, savedAt: new Date().toISOString() })
      if (r.error) setError(r.error)
      onLoaded(r.calls)
    })
  }

  const load = async (file: File | undefined) => {
    if (!file) return
    setError(undefined)
    try {
      const parsed = readServiceTagsFile(file.name, await file.text())
      await saveServiceTags({ file: parsed, source: { kind: 'file', name: file.name }, savedAt: new Date().toISOString() })
      onLoaded()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div
      className={cn('space-y-3 rounded-lg border border-dashed p-4', dragging && 'border-primary bg-primary/5')}
      onDragOver={(e: DragEvent) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e: DragEvent) => {
        e.preventDefault()
        setDragging(false)
        void load(e.dataTransfer.files[0])
      }}
    >
      <p className="text-sm">
        {hasList ? 'Get a newer list: ' : 'Get the list first: '}
        through the lookup server, or download <span className="font-mono">ServiceTags_Public_&lt;date&gt;.json</span> from{' '}
        <a href={DOWNLOAD_PAGE} target="_blank" rel="noreferrer" className="underline underline-offset-2">
          Microsoft
        </a>{' '}
        yourself and drop it here. Microsoft publishes a new one each week. Either way the list stays in this browser.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void download()} disabled={!online || busy}>
          {busy && <Spinner />}
          {busy ? 'Downloading…' : 'Download through the lookup server'}
        </Button>
        <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
          Load a file
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            void load(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {!online && <span className="text-xs text-muted-foreground">The download needs online lookups, turned on at the bottom of the menu.</span>}
      </div>
      {busy && (
        <Pending
          label="Downloading Microsoft’s service tag list through the lookup server"
          hints={[{ after: 3, text: 'The list is several megabytes; the lookup server fetches it from Microsoft the first time and keeps a copy.' }]}
          onStop={request.stop}
        />
      )}
      {(error ?? request.error) && <ErrorText>{error ?? request.error}</ErrorText>}
    </div>
  )
}

function TagName({ tag, onOpen }: { tag: ServiceTag; onOpen: (name: string) => void }) {
  return (
    <button type="button" className="text-left font-mono underline-offset-2 hover:underline" onClick={() => onOpen(tag.name)}>
      {tag.name}
    </button>
  )
}

const where = (t: ServiceTag) => <span className="text-muted-foreground">{[t.service, t.region ?? 'all regions'].filter(Boolean).join(' · ')}</span>

function Hits({ hits, onOpen, prefix }: { hits: TagHit[]; onOpen: (name: string) => void; prefix: boolean }) {
  if (!hits.length) return <Muted>No service tag holds it.</Muted>
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tag</TableHead>
            <TableHead>Service and region</TableHead>
            <TableHead>{prefix ? 'Overlapping prefixes' : 'Holding prefix'}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {hits.slice(0, MAX_ROWS).map((h) => (
            <TableRow key={h.tag.name}>
              <TableCell>
                <TagName tag={h.tag} onOpen={onOpen} />
                {prefix && !h.whole && (
                  <Badge variant="secondary" className="ml-2 font-normal">
                    part of it
                  </Badge>
                )}
              </TableCell>
              <TableCell>{where(h.tag)}</TableCell>
              <TableCell className="font-mono text-xs">
                {h.matched.slice(0, 5).map(formatCidr).join(', ')}
                {h.matched.length > 5 && ` and ${h.matched.length - 5} more`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {hits.length > MAX_ROWS && (
        <Muted>
          Showing {MAX_ROWS} of {hits.length} tags.
        </Muted>
      )}
    </>
  )
}

function Results({ data, query, onOpen }: { data: ServiceTagData; query: string; onOpen: (name: string) => void }) {
  const result = useMemo(() => queryTags(data, query), [data, query])
  if (result.kind === 'empty') return <Muted>Type an address (20.38.98.10), a prefix (20.38.96.0/19) or part of a tag name (Storage.WestEurope).</Muted>
  if (result.kind === 'address')
    return (
      <Section title={`Tags holding ${result.text}`}>
        <Hits hits={result.hits} onOpen={onOpen} prefix={false} />
      </Section>
    )
  if (result.kind === 'prefix')
    return (
      <Section title={`Tags overlapping ${formatCidr(result.cidr)}`}>
        <Hits hits={result.hits} onOpen={onOpen} prefix />
      </Section>
    )
  if (!result.tags.length) return <Muted>No tag name, service or region contains "{result.text}".</Muted>
  return (
    <Section title={`${result.tags.length} ${result.tags.length === 1 ? 'tag' : 'tags'} matching "${result.text}"`}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tag</TableHead>
            <TableHead>Service and region</TableHead>
            <TableHead className="text-right">IPv4</TableHead>
            <TableHead className="text-right">IPv6</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {result.tags.slice(0, MAX_ROWS).map((t) => (
            <TableRow key={t.name}>
              <TableCell>
                <TagName tag={t} onOpen={onOpen} />
              </TableCell>
              <TableCell>{where(t)}</TableCell>
              <TableCell className="text-right font-mono">{t.prefixes.filter((p) => p.version === 4).length}</TableCell>
              <TableCell className="text-right font-mono">{t.prefixes.filter((p) => p.version === 6).length}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {result.tags.length > MAX_ROWS && (
        <Muted>
          Showing {MAX_ROWS} of {result.tags.length}; type more of the name to narrow it down.
        </Muted>
      )}
    </Section>
  )
}

function TagDetail({ tag, onClose }: { tag: ServiceTag; onClose: () => void }) {
  const v4 = tag.prefixes.filter((p) => p.version === 4)
  const v6 = tag.prefixes.filter((p) => p.version === 6)
  return (
    <Section
      title={`${tag.name}: ${tag.prefixes.length.toLocaleString()} prefixes`}
      actions={
        <div className="flex flex-wrap gap-2">
          {v4.length > 0 && <CopyButton text={prefixList(tag, 4)} label="Copy IPv4" />}
          {v6.length > 0 && <CopyButton text={prefixList(tag, 6)} label="Copy IPv6" />}
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <p className="text-sm">{where(tag)}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {[
          ['IPv4', v4],
          ['IPv6', v6],
        ].map(([label, list]) => (
          <div key={label as string} className="min-w-0 space-y-1">
            <h3 className="text-sm font-medium">
              {label as string} <span className="text-muted-foreground">({(list as typeof v4).length})</span>
            </h3>
            <pre className="max-h-96 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs">
              {(list as typeof v4).map(formatCidr).join('\n') || 'none'}
            </pre>
          </div>
        ))}
      </div>
    </Section>
  )
}

const editionOf = (d: ServiceTagData) => d.file.feeds[0]
const editionName = (d: ServiceTagData) => {
  const f = editionOf(d)
  return f ? `${f.published ?? '?'} (${f.version ?? 'no change number'})` : 'unknown edition'
}

/** Compares the loaded list with another edition loaded from a file, which is not kept. */
function Editions({ data }: { data: ServiceTagData }) {
  const [other, setOther] = useState<ServiceTagData>()
  const [error, setError] = useState<string>()
  const [filter, setFilter] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const load = async (file: File | undefined) => {
    if (!file) return
    setError(undefined)
    try {
      setOther(serviceTagData(readServiceTagsFile(file.name, await file.text())))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  // The edition with the earlier publish date is the older one; the same date counts the loaded list as newer.
  const swap = other && (editionOf(other)?.published ?? '') > (editionOf(data)?.published ?? '')
  const [older, newer] = other ? (swap ? [data, other] : [other, data]) : [undefined, undefined]
  const c = useMemo(() => (older && newer ? compareEditions(older, newer) : undefined), [older, newer])
  const f = filter.trim().toLowerCase()
  const changed = c?.changed.filter((t) => !f || t.name.toLowerCase().includes(f)) ?? []

  return (
    <Section
      title="Compare with another edition"
      actions={
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
            {other ? 'Load a different file' : 'Load a file'}
          </Button>
          {other && (
            <Button size="sm" variant="ghost" onClick={() => setOther(undefined)}>
              Close
            </Button>
          )}
          <input
            ref={input}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="Service tags file to compare with"
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              void load(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>
      }
    >
      {!other && (
        <Muted>
          Load an older or newer ServiceTags_Public file to see which tags and prefixes changed between the two, for example since the last time an NSG or
          firewall allow list was built. That file is only compared, not kept.
        </Muted>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {c && older && newer && (
        <>
          <p className="text-sm">
            From {editionName(older)} to {editionName(newer)}: {count(c.changed.length, 'tag')} changed, {count(c.newTags.length, 'new tag')},{' '}
            {count(c.goneTags.length, 'tag')} gone, {count(c.unchanged, 'tag')} unchanged.
          </p>
          {(c.newTags.length > 0 || c.goneTags.length > 0) && (
            <FactList
              rows={[
                ...(c.newTags.length ? ([['New tags', c.newTags.map((t) => t.name).join(', ')]] as [string, string][]) : []),
                ...(c.goneTags.length ? ([['Gone tags', c.goneTags.map((t) => t.name).join(', ')]] as [string, string][]) : []),
              ]}
            />
          )}
          {c.changed.length > 0 && (
            <>
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter changed tags, e.g. westeurope"
                aria-label="Filter changed tags"
                className="h-8 max-w-sm"
              />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tag</TableHead>
                    <TableHead className="text-right">Added</TableHead>
                    <TableHead className="text-right">Removed</TableHead>
                    <TableHead>Prefixes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {changed.slice(0, MAX_ROWS).map((t) => {
                    const text = [...t.added.map((p) => `+ ${formatCidr(p)}`), ...t.removed.map((p) => `- ${formatCidr(p)}`)].join('\n')
                    return (
                      <TableRow key={t.name} className="align-top">
                        <TableCell className="font-mono">{t.name}</TableCell>
                        <TableCell className="text-right text-emerald-700 tabular-nums dark:text-emerald-400">{t.added.length || ''}</TableCell>
                        <TableCell className="text-right text-red-700 tabular-nums dark:text-red-400">{t.removed.length || ''}</TableCell>
                        <TableCell>
                          <details>
                            <summary className="cursor-pointer text-xs text-muted-foreground">Show</summary>
                            <div className="mt-1 flex items-start gap-2">
                              <pre className="max-h-60 overflow-auto font-mono text-xs">{text}</pre>
                              <CopyButton text={text} />
                            </div>
                          </details>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
              {changed.length > MAX_ROWS && (
                <Muted>
                  Showing the first {MAX_ROWS} of {changed.length}; filter to narrow it down.
                </Muted>
              )}
              {!changed.length && <Muted>No changed tag matches.</Muted>}
            </>
          )}
        </>
      )}
    </Section>
  )
}

export default function ServiceTags() {
  const { stored, loading, error } = useStoredServiceTags()
  const [query, setQuery] = useUrlState('q', '')
  const [tagName, setTagName] = useUrlState('tag', '')
  const [calls, setCalls] = useState<CallRecord[]>()
  const data = useMemo(() => (stored ? serviceTagData(stored.file) : undefined), [stored])
  const tag = data && tagName ? findTag(data, tagName) : undefined

  return (
    <ToolPage
      title="Service tags"
      description="Which Azure service tags hold an address or a prefix, and which prefixes a tag holds, from Microsoft's public service tags list. Lookups run in this browser; only getting the list needs the lookup server or a file."
    >
      {error && <ErrorText>Could not read the browser database: {error}</ErrorText>}
      {!loading && (
        <>
          {stored && (
            <Source
              stored={stored}
              onForget={() => {
                setCalls(undefined)
                void forgetServiceTags()
              }}
            />
          )}
          <Loader hasList={!!stored} onLoaded={setCalls} />
          {calls && <CallLog calls={calls} />}
          {data && (
            <>
              {data.skipped.length > 0 && <Muted>{data.skipped.length} prefixes in the list could not be read and are left out.</Muted>}
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Address, prefix or tag name"
                aria-label="Address, prefix or tag name"
                className="max-w-xl font-mono"
                spellCheck={false}
              />
              {tag ? <TagDetail tag={tag} onClose={() => setTagName('')} /> : tagName ? <Muted>No tag named {tagName} in this list.</Muted> : null}
              <Results data={data} query={query} onOpen={setTagName} />
              <Editions data={data} />
            </>
          )}
          {!data && (
            <Muted>
              Addresses in a single estate can also be checked on{' '}
              <Link to="/what-is" className="underline underline-offset-2">
                IP lookup
              </Link>{' '}
              with online lookups on.
            </Muted>
          )}
        </>
      )}
    </ToolPage>
  )
}
