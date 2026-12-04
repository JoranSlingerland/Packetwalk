import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { parseCidrDetailed, subnetInfo } from '@/core/ip'

export default function SubnetCalculator() {
  // The input is mirrored into the URL so a result can be bookmarked, but the
  // field keeps its own state: reading it back from the URL lags behind fast
  // typing and drops keystrokes.
  const [params, setParams] = useSearchParams()
  const [input, setInput] = useState(() => params.get('cidr') ?? '10.101.1.0/24')
  const onInput = (value: string) => {
    setInput(value)
    setParams({ cidr: value }, { replace: true })
  }

  let error: string | undefined
  let info: ReturnType<typeof subnetInfo> | undefined
  let note: string | undefined
  try {
    const parsed = parseCidrDetailed(input)
    info = subnetInfo(parsed.cidr)
    if (parsed.hostBitsSet) note = `Host bits were set; showing ${info.cidr}.`
  } catch (e) {
    error = (e as Error).message
  }

  const rows: [string, string | undefined][] = info
    ? [
        ['Network', info.network],
        ['Broadcast', info.broadcast],
        ['First usable', info.firstUsable],
        ['Last usable', info.lastUsable],
        ['Mask', info.mask],
        ['Wildcard', info.wildcard],
        ['Total addresses', info.total.toLocaleString()],
        ['Usable hosts', info.usable.toLocaleString()],
      ]
    : []

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold">Subnet calculator</h1>
      <div className="space-y-2">
        <Label htmlFor="cidr">Prefix (IPv4 or IPv6)</Label>
        <Input
          id="cidr"
          value={input}
          spellCheck={false}
          aria-invalid={!!error}
          onChange={(e) => onInput(e.target.value)}
          className="font-mono"
        />
        {error && <p className="text-destructive text-sm">{error}</p>}
        {note && <p className="text-muted-foreground text-sm">{note}</p>}
      </div>
      {info && (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
          {rows
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-mono">{v}</dd>
              </div>
            ))}
        </dl>
      )}
    </div>
  )
}
