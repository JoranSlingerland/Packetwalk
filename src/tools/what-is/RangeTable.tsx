import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { SpecialRange } from '@/core/ip'
import { RfcText } from '@/components/rfc-text'

function Reference({ r }: { r: SpecialRange }) {
  return r.reference.startsWith('http') ? (
    <a className="underline" href={r.reference} target="_blank" rel="noreferrer">
      Microsoft docs
    </a>
  ) : (
    <RfcText text={r.reference} />
  )
}

export function RangeTable({ ranges }: { ranges: SpecialRange[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Range</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Source</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ranges.map((r) => (
          <TableRow key={r.cidrText}>
            <TableCell className="font-mono">{r.cidrText}</TableCell>
            <TableCell>
              {r.name}
              {r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
            </TableCell>
            <TableCell className="whitespace-nowrap">
              <Reference r={r} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
