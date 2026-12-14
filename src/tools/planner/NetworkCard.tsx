import { useState } from 'react'
import { Pin, PinOff, Plus, Rows3, Trash2, X } from 'lucide-react'
import { AddressBar, type BarBlock } from '@/components/address-bar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Tip } from '@/components/ui/tooltip'
import { purposeById, SUBNET_PURPOSES, type SubnetPurposeId } from '@/core/azure/subnet-rules'
import type { Issue } from '@/core/azure/vnet-plan'
import { bitsOf, containsCidr, formatCidr, sizeOf, type Cidr } from '@/core/ip'
import { addSubnet, editSubnet, freeName, removeNetwork, replaceLine, setSplit, type PlacedNetwork, type PlacedSubnet } from '@/core/plan'
import { cn } from '@/lib/utils'
import { fmt, GENERIC_COLORS, pct, PURPOSE_COLOR, ROLE_COLOR, ROLE_LABEL, type PlannerContext } from './shared'
import { SupernetLocator } from './SupernetLocator'

export function IssueList({ issues, className }: { issues: Issue[]; className?: string }) {
  if (!issues.length) return null
  return (
    <ul className={cn('space-y-0.5 text-xs', className)}>
      {issues.map((i, n) => (
        <li
          key={n}
          className={cn(
            i.severity === 'error' ? 'text-destructive' : i.severity === 'warning' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
          )}
        >
          {i.message}
        </li>
      ))}
    </ul>
  )
}

/** A name field that commits as you type, but lets the field be empty for a moment while you retype it. */
function NameInput({ value, label, onCommit }: { value: string; label: string; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState<string>()
  return (
    <Input
      aria-label={label}
      className="h-8 w-full font-mono md:w-56"
      value={draft ?? value}
      onFocus={() => setDraft(value)}
      onBlur={() => setDraft(undefined)}
      onChange={(e) => {
        setDraft(e.target.value)
        if (e.target.value.trim()) onCommit(e.target.value)
      }}
      spellCheck={false}
    />
  )
}

/** Azure: by purpose, ordinary subnets in two alternating greens so neighbours stay apart. Generic: the four pair colours in turn. */
function subnetColor(azure: boolean, purpose: SubnetPurposeId, i: number) {
  if (!azure) return GENERIC_COLORS[i % GENERIC_COLORS.length]
  return purpose === 'workload' && i % 2 === 1 ? 'bg-pair-green/55' : PURPOSE_COLOR[purpose]
}

function prefixChoices(net: PlacedNetwork, azure: boolean): number[] {
  const space = net.spaces[0]
  const bits = space ? bitsOf(space.version) : 32
  const from = space?.prefix ?? 8
  const to = azure && bits === 32 ? 29 : bits
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
}

function SubnetRow({ s, net, i, index, ctx }: { s: PlacedSubnet; net: PlacedNetwork; i: number; index: number; ctx: PlannerContext }) {
  const azure = ctx.layout.rules === 'azure'
  const doc = ctx.layout.doc
  const purpose = purposeById(s.purpose)
  const active = ctx.activeLine === s.line
  const color = subnetColor(azure, s.purpose, i)

  const resize = (prefix: number) => {
    const sized = editSubnet(ctx.text, doc, s.line, { size: `/${prefix}` })
    if (s.auto) return ctx.apply(sized)
    // A pinned subnet stays pinned: at the best free block of its new size.
    const again = ctx.relayout(sized)
    const placed = again.networks.flatMap((n) => n.subnets).find((x) => x.line === s.line)
    ctx.apply(placed?.cidr ? editSubnet(sized, again.doc, s.line, { size: formatCidr(placed.cidr) }) : sized)
  }
  const togglePin = () => {
    if (s.auto && s.cidr) ctx.apply(editSubnet(ctx.text, doc, s.line, { size: formatCidr(s.cidr) }))
    else if (!s.auto && s.prefix !== undefined) ctx.apply(editSubnet(ctx.text, doc, s.line, { size: `/${s.prefix}` }))
  }

  return (
    <tr
      className={cn(
        'border-b align-top last:border-b-0',
        // Phones: name and size, then address, usable and remove, then purpose.
        'max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto_auto] max-md:items-start max-md:gap-x-2 max-md:gap-y-1 max-md:py-2 max-md:[&>td]:p-0',
        active && 'bg-accent/60',
      )}
      onMouseEnter={() => ctx.setHoverLine(s.line)}
      onMouseLeave={() => ctx.setHoverLine(undefined)}
    >
      <td className="py-1.5 pr-2 pl-1 max-md:row-start-1">
        <button
          type="button"
          onClick={() => ctx.goToLine(s.line)}
          className="relative mt-2 block size-2.5 rounded-full outline-none before:absolute before:-inset-2 focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Show ${s.name} in the plan text (line ${s.line + 1})`}
        >
          <span className={cn('block size-2.5 rounded-full', color)} />
        </button>
      </td>
      <td className="py-1.5 pr-2 max-md:col-span-2 max-md:row-start-1">
        <NameInput value={s.name} label={`Name of ${s.name}`} onCommit={(name) => ctx.apply(editSubnet(ctx.text, doc, s.line, { name }))} />
        <IssueList issues={s.issues} className="mt-1 max-w-md" />
      </td>
      <td className="py-1.5 pr-2 max-md:col-start-4 max-md:row-start-1">
        <NativeSelect
          aria-label={`Size of ${s.name}`}
          className="h-8"
          value={s.prefix ?? ''}
          onChange={(e) => resize(Number(e.target.value))}
          disabled={!net.spaces.length}
        >
          {s.prefix === undefined && <option value="">—</option>}
          {prefixChoices(net, azure).map((p) => (
            <option key={p} value={p}>
              /{p}
            </option>
          ))}
        </NativeSelect>
      </td>
      <td className="py-1.5 pr-2 font-mono text-sm whitespace-nowrap max-md:col-start-2 max-md:row-start-2">
        <div className="flex h-8 items-center gap-1">
          <span className={cn(!s.cidr && 'text-muted-foreground')}>{s.cidr ? formatCidr(s.cidr) : 'not placed'}</span>
          {(s.cidr || !s.auto) && (
            <Tip content={s.auto ? 'Placed by the planner: pin it here so it never moves' : 'Pinned here. Unpin to let the planner place it by size'}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground"
                onClick={togglePin}
                aria-label={s.auto ? `Pin ${s.name}` : `Unpin ${s.name}`}
              >
                {s.auto ? <PinOff className="size-3.5" /> : <Pin className="size-3.5 text-foreground" />}
              </Button>
            </Tip>
          )}
        </div>
      </td>
      <td className="py-1.5 pr-2 text-right font-mono text-sm whitespace-nowrap max-md:col-start-3 max-md:row-start-2">
        <div className="flex h-8 flex-col justify-center leading-tight">
          <span>
            {s.usable !== undefined ? fmt(s.usable) : '—'}
            <span className="font-sans text-xs text-muted-foreground md:hidden"> usable</span>
          </span>
          {s.hosts !== undefined && <span className="text-xs text-muted-foreground">needs {fmt(s.hosts)}</span>}
        </div>
      </td>
      {azure && (
        <td className="py-1.5 pr-2 max-md:col-span-3 max-md:col-start-2 max-md:row-start-3">
          <NativeSelect
            aria-label={`Purpose of ${s.name}`}
            className="h-8 w-full md:w-48"
            value={s.purpose}
            onChange={(e) => {
              const next = purposeById(e.target.value)
              // A fixed Azure name implies its purpose, so leaving one renames the subnet too.
              const name = next.requiredName ?? (purpose.requiredName ? freeName(ctx.layout, index, next.defaultName) : undefined)
              ctx.apply(editSubnet(ctx.text, doc, s.line, { purpose: next.requiredName ? null : next.id, ...(name ? { name } : {}) }))
            }}
          >
            {SUBNET_PURPOSES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
          {purpose.requiredName && <span className="sr-only">Named {purpose.requiredName}</span>}
        </td>
      )}
      <td className="py-1.5 text-right max-md:col-start-4 max-md:row-start-2">
        <Tip content="Remove this subnet">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={() => ctx.apply(replaceLine(ctx.text, s.line, []))}
            aria-label={`Remove ${s.name}`}
          >
            <Trash2 />
          </Button>
        </Tip>
      </td>
    </tr>
  )
}

function AddRow({ net, index, ctx }: { net: PlacedNetwork; index: number; ctx: PlannerContext }) {
  const azure = ctx.layout.rules === 'azure'
  const choices = prefixChoices(net, azure)
  const fallback = net.spaces[0]?.version === 6 ? 64 : 26
  const [prefix, setPrefix] = useState(choices.includes(fallback) ? fallback : (choices.at(-1) ?? fallback))
  const [name, setName] = useState('')
  const add = (subnet: { name: string; prefix: number; purpose?: SubnetPurposeId }) =>
    ctx.apply(addSubnet(ctx.text, ctx.layout, index, subnet, ctx.relayout).text)
  // Gateway, firewall, Bastion and the like: offered where they usually go, not in spokes.
  const specials =
    azure && net.role !== 'spoke'
      ? SUBNET_PURPOSES.filter((p) => p.requiredName && !net.subnets.some((s) => s.name.toLowerCase() === p.requiredName!.toLowerCase()))
      : []

  return (
    <div className="flex flex-wrap items-center gap-2">
      <form
        className="flex min-w-0 flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add({ name: name.trim().replace(/\s+/g, '-') || freeName(ctx.layout, index, azure ? 'snet' : 'subnet'), prefix })
          setName('')
        }}
      >
        <Input
          aria-label={`New subnet name in ${net.name}`}
          className="h-8 w-32 font-mono sm:w-40"
          placeholder={freeName(ctx.layout, index, azure ? 'snet' : 'subnet')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
        />
        <NativeSelect aria-label="New subnet size" className="h-8" value={prefix} onChange={(e) => setPrefix(Number(e.target.value))}>
          {choices.map((p) => (
            <option key={p} value={p}>
              /{p}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="outline" size="sm">
          <Plus />
          Add subnet
        </Button>
      </form>
      {specials.length > 0 && (
        <NativeSelect
          aria-label={`Add an Azure service subnet to ${net.name}`}
          className="h-8 w-56 text-muted-foreground"
          value=""
          onChange={(e) => {
            const p = specials.find((x) => x.id === e.target.value)
            if (p) add({ name: p.requiredName!, prefix: p.recommendedPrefix ?? p.minPrefix })
          }}
        >
          <option value="">Add Azure service subnet…</option>
          {specials.map((p) => (
            <option key={p.id} value={p.id}>
              {p.requiredName} (/{p.recommendedPrefix ?? p.minPrefix})
            </option>
          ))}
        </NativeSelect>
      )}
    </div>
  )
}

/**
 * The equal split from the GUI: offered on a network with one address space
 * and no subnets; once split, it changes the size or takes the split away.
 * Writes "split into /P", the same line you would type.
 */
function SplitRow({ net, index, ctx }: { net: PlacedNetwork; index: number; ctx: PlannerContext }) {
  const azure = ctx.layout.rules === 'azure'
  const space = net.spaces[0]!
  const choices = prefixChoices(net, azure).filter((p) => p > space.prefix)
  // A split typed by hand may be finer than the list offers; keep it selectable.
  if (net.split && !choices.includes(net.split.prefix)) choices.push(net.split.prefix)
  const fallback = Math.min(space.prefix + 2, choices.at(-1) ?? space.prefix + 2)
  const [prefix, setPrefix] = useState(fallback)
  const apply = (p: number | null) => ctx.apply(setSplit(ctx.text, ctx.layout.doc, index, p === null ? null : { kind: 'prefix', prefix: p }))
  const count = (p: number) => fmt(2n ** BigInt(p - space.prefix))
  if (!choices.length) return null
  const select = (value: number, onChange: (p: number) => void) => (
    <NativeSelect aria-label={`Equal split size for ${net.name}`} className="h-8" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {choices.map((p) => (
        <option key={p} value={p}>
          /{p} · {count(p)} subnets
        </option>
      ))}
    </NativeSelect>
  )

  if (net.split) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Split into</span>
        {select(net.split.prefix, (p) => apply(p))}
        <Button type="button" variant="ghost" size="sm" onClick={() => apply(null)}>
          <X />
          Remove split
        </Button>
      </div>
    )
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        apply(prefix)
      }}
    >
      <span className="text-muted-foreground">Or split it equally:</span>
      {select(prefix, setPrefix)}
      <Button type="submit" variant="outline" size="sm">
        <Rows3 />
        Split
      </Button>
    </form>
  )
}

function SpaceBar({ space, net, ctx }: { space: Cidr; net: PlacedNetwork; ctx: PlannerContext }) {
  const azure = ctx.layout.rules === 'azure'
  const blocks: BarBlock[] = net.split
    ? net.split.subnets.map((c, i) => ({
        cidr: c,
        label: `#${i + 1}`,
        tip: (
          <>
            {formatCidr(c)}
            <br />
            {fmt(net.split!.usable)} usable
          </>
        ),
        className: cn(GENERIC_COLORS[i % 2], 'font-medium text-white'),
        active: ctx.activeLine === net.split!.line,
      }))
    : net.subnets.flatMap((s, i) =>
        s.cidr && space.version === s.cidr.version && s.cidr.network >= space.network && s.cidr.network < space.network + sizeOf(space)
          ? [
              {
                cidr: s.cidr,
                label: s.name,
                tip: (
                  <>
                    <span className="font-medium">{s.name}</span> · {formatCidr(s.cidr)}
                    <br />
                    {azure ? `${purposeById(s.purpose).label}, ` : ''}
                    {fmt(s.usable ?? 0n)} usable · line {s.line + 1}
                  </>
                ),
                className: cn(subnetColor(azure, s.purpose, i), 'font-medium text-white'),
                error: s.issues.some((x) => x.severity === 'error'),
                active: ctx.activeLine === s.line,
                onHover: (on: boolean) => ctx.setHoverLine(on ? s.line : undefined),
                onSelect: () => ctx.goToLine(s.line),
              },
            ]
          : [],
      )
  return <AddressBar range={space} blocks={blocks} label={`Address map of ${net.name}, ${formatCidr(space)}`} />
}

/** One network: its map, its subnets as editable rows, and adding more. */
export function NetworkCard({ net, index, ctx }: { net: PlacedNetwork; index: number; ctx: PlannerContext }) {
  const azure = ctx.layout.rules === 'azure'
  const showRole = ctx.layout.networks.length > 1 || net.role !== 'network'
  return (
    <section
      className={cn('min-w-0 space-y-3 rounded-lg border bg-card/40 p-4', ctx.activeLine === net.line && 'border-foreground/40')}
      aria-label={`${ROLE_LABEL[net.role]} ${net.name}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          {showRole && (
            <span className="flex items-center gap-1.5 self-center text-xs text-muted-foreground">
              <span className={cn('size-2.5 rounded-full', ROLE_COLOR[net.role])} aria-hidden />
              {ROLE_LABEL[net.role]}
            </span>
          )}
          <button type="button" className="font-mono font-semibold hover:underline" onClick={() => ctx.goToLine(net.line)}>
            {net.name}
          </button>
          <span className="font-mono text-sm text-muted-foreground">{net.spaces.map(formatCidr).join(', ')}</span>
        </div>
        <div className="flex items-center gap-2">
          {net.size > 0n && (
            <span className="text-sm text-muted-foreground">
              {fmt(net.used)} of {fmt(net.size)} addresses used ({pct(net.used, net.size)}%)
            </span>
          )}
          <Tip content="Remove this network and its subnets">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground"
              onClick={() => ctx.apply(removeNetwork(ctx.text, ctx.layout.doc, index))}
              aria-label={`Remove ${net.name} and its subnets`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </Tip>
        </div>
      </header>
      <IssueList issues={net.issues} />
      {net.spaces.map((sp) => {
        const sup = ctx.layout.supernet
        return (
          <div key={formatCidr(sp)}>
            {sup && sup.version === sp.version && containsCidr(sup, sp) && (
              <SupernetLocator supernet={sup} space={sp} net={net} networks={ctx.layout.networks} />
            )}
            <SpaceBar space={sp} net={net} ctx={ctx} />
          </div>
        )
      })}

      {net.split && (
        <div className="space-y-1.5 text-sm">
          {net.spaces.length === 1 && <SplitRow net={net} index={index} ctx={ctx} />}
          <p>
            {fmt(net.split.total)} subnets of /{net.split.prefix}, {fmt(net.split.usable)} usable each
            {net.split.total > BigInt(net.split.subnets.length) && <span className="text-muted-foreground"> (first {net.split.subnets.length} listed)</span>}
          </p>
          <p className="max-h-40 overflow-auto font-mono text-xs leading-relaxed text-muted-foreground">{net.split.subnets.map(formatCidr).join('  ')}</p>
        </div>
      )}

      {net.subnets.length > 0 && (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm max-md:block">
            <thead className="text-left text-xs text-muted-foreground max-md:sr-only">
              <tr className="border-b">
                <th className="w-5 py-1.5 font-normal">
                  <span className="sr-only">Line</span>
                </th>
                <th className="py-1.5 pr-2 font-normal">Name</th>
                <th className="py-1.5 pr-2 font-normal">Size</th>
                <th className="py-1.5 pr-2 font-normal">Address</th>
                <th className="py-1.5 pr-2 text-right font-normal">Usable</th>
                {azure && <th className="py-1.5 pr-2 font-normal">Purpose</th>}
                <th className="py-1.5 font-normal">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {net.subnets.map((s, i) => (
                <SubnetRow key={s.line} s={s} net={net} i={i} index={index} ctx={ctx} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!net.split && net.spaces.length > 0 && <AddRow net={net} index={index} ctx={ctx} />}
      {!net.split && !net.subnets.length && net.spaces.length === 1 && <SplitRow net={net} index={index} ctx={ctx} />}

      {net.free.length > 0 && !net.split && (
        <p className="text-xs text-muted-foreground">
          Free: <span className="font-mono">{net.free.map(formatCidr).join(', ')}</span>
        </p>
      )}
    </section>
  )
}
