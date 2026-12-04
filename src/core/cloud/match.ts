import { containsIp, formatCidr, tryParseCidr, type Cidr, type IpAddress } from '../ip'
import type { CloudId, CloudRangeFile, RangeTag } from './feeds'

/** One published prefix that contains the address, with every tag it carries. */
export interface CloudMatch {
  cloud: CloudId
  prefix: string
  tags: RangeTag[]
}

interface Entry {
  cidr: Cidr
  tags: number[]
}

/** A provider's prefixes, parsed once and split by IP version for lookups. */
export class CloudRangeIndex {
  readonly file: CloudRangeFile
  private v4: Entry[] = []
  private v6: Entry[] = []
  /** Prefixes in the feed that didn't parse; kept so a bad feed is noticed, not silently thinned. */
  readonly skipped: string[] = []

  constructor(file: CloudRangeFile) {
    this.file = file
    for (const [text, tags] of file.prefixes) {
      const cidr = tryParseCidr(text)
      if (!cidr) {
        this.skipped.push(text)
        continue
      }
      ;(cidr.version === 4 ? this.v4 : this.v6).push({ cidr, tags })
    }
  }

  get size() {
    return this.v4.length + this.v6.length
  }

  /** Every prefix that contains the address, most specific first. */
  match(addr: IpAddress): CloudMatch[] {
    const list = addr.version === 4 ? this.v4 : this.v6
    return list
      .filter((e) => containsIp(e.cidr, addr))
      .sort((a, b) => b.cidr.prefix - a.cidr.prefix)
      .map((e) => ({
        cloud: this.file.cloud,
        prefix: formatCidr(e.cidr),
        tags: e.tags.map((i) => this.file.tags[i]!),
      }))
  }
}
