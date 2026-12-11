import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ErrorText } from '@/components/tool-page'

export function ListInput({
  id,
  label,
  value,
  onChange,
  rows = 8,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  rows?: number
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} className="font-mono" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
    </div>
  )
}

export function InvalidList({ invalid }: { invalid: { text: string; reason: string }[] }) {
  if (invalid.length === 0) return null
  return (
    <div className="space-y-1">
      {invalid.map((i) => (
        <ErrorText key={i.text}>{i.reason}</ErrorText>
      ))}
    </div>
  )
}
