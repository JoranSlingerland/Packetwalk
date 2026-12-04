import { useState } from 'react'
import { useLocation } from 'react-router'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { CopyButton } from '@/components/copy-button'
import { Segmented } from '@/components/segmented'
import { ErrorText, Muted, Section, ToolPage } from '@/components/tool-page'
import { formatListCidr, parseIpList, summarize, uniqueSortedCidrs } from '@/core/ip'
import { useUrlState } from '@/lib/use-url-state'

const EXAMPLE = `Allowed sources (from the change request):
10.0.0.5, 10.0.0.4; 10.0.0.5
"192.168.1.10 - 192.168.1.12"
10.0.1.0/24 10.0.0.0/24
2001:db8::1  2001:DB8:0:0::1
172.16.300.1  10.0.2.7/24`

type Output = 'sorted' | 'summarized'
type Separator = 'newline' | 'comma' | 'space'
const SEPARATORS: Record<Separator, string> = { newline: '\n', comma: ', ', space: ' ' }

export default function ListCleaner() {
  // A list pasted on the home page arrives as navigation state, never in the URL.
  const pasted = (useLocation().state as { text?: string } | null)?.text
  const [text, setText] = useState(pasted ?? EXAMPLE)
  const [output, setOutput] = useUrlState('out', 'sorted')
  const [separator, setSeparator] = useUrlState('sep', 'newline')
  const [bareHosts, setBareHosts] = useUrlState('bare', 'yes')

  const parsed = parseIpList(text)
  const unique = uniqueSortedCidrs(parsed.entries)
  const result = output === 'summarized' ? summarize(unique) : unique
  const out = result.map((c) => formatListCidr(c, bareHosts === 'yes')).join(SEPARATORS[separator as Separator])
  const hostBits = parsed.entries.filter((e) => e.hostBitsSet)
  const total = parsed.entries.reduce((n, e) => n + e.cidrs.length, 0)

  return (
    <ToolPage title="IP list cleaner" description="Paste a messy list. Addresses, prefixes and ranges are pulled out, validated, deduplicated and sorted.">
      <div className="flex flex-wrap gap-3">
        <Segmented<Output>
          aria-label="Output"
          value={output as Output}
          onChange={setOutput}
          options={[
            { value: 'sorted', label: 'Sorted, unique' },
            { value: 'summarized', label: 'Summarized' },
          ]}
        />
        <Segmented<Separator>
          aria-label="Separator"
          value={separator as Separator}
          onChange={setSeparator}
          options={[
            { value: 'newline', label: 'Lines' },
            { value: 'comma', label: 'Commas' },
            { value: 'space', label: 'Spaces' },
          ]}
        />
        <Segmented
          aria-label="Single hosts"
          value={bareHosts}
          onChange={setBareHosts}
          options={[
            { value: 'yes', label: '10.0.0.1' },
            { value: 'no', label: '10.0.0.1/32' },
          ]}
        />
      </div>

      <div className="grid gap-8 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="input">Input</Label>
          <Textarea id="input" className="font-mono" rows={16} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        </div>
        <Section title="Clean list" actions={<CopyButton text={out} />}>
          <Muted>
            {parsed.entries.length} found, {total - unique.length} duplicates removed, {result.length} out.
          </Muted>
          <pre className="max-h-[26rem] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-sm whitespace-pre-wrap">{out || '(nothing)'}</pre>
        </Section>
      </div>

      {(parsed.invalid.length > 0 || hostBits.length > 0 || parsed.ignored.length > 0) && (
        <Section title="Notes">
          {parsed.invalid.map((i) => (
            <ErrorText key={i.text}>Skipped {i.reason}</ErrorText>
          ))}
          {hostBits.map((e) => (
            <Muted key={e.text}>
              {e.text} has host bits set; read as {formatListCidr(e.cidrs[0]!, false)}.
            </Muted>
          ))}
          {parsed.ignored.length > 0 && <Muted>Ignored words: {parsed.ignored.join(' ')}</Muted>}
        </Section>
      )}
    </ToolPage>
  )
}
