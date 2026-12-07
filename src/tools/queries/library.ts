import { parseQueryFile, type QueryFile } from '@/core/imports'

const files = import.meta.glob<string>('/queries/*.kql', { query: '?raw', import: 'default', eager: true })

/** The order the page lists them in: the estate's shape first, then what sits in it. */
const ORDER = [
  'vnets',
  'peerings',
  'nsgs',
  'route-tables',
  'nics',
  'private-endpoints',
  'private-dns-zones',
  'private-dns-records',
  'hybrid',
  'vwan-hubs',
  'vwan-gateways',
  'vwan-sites',
  'firewalls',
  'load-balancers',
  'firewall-rules',
]

const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length)

export const QUERIES: QueryFile[] = Object.entries(files)
  .map(([path, text]) => parseQueryFile(/([^/]+)\.kql$/.exec(path)![1]!, text))
  .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id))

/** The Azure CLI command for a query: needs `az extension add --name resource-graph` once. */
export function cliCommand(q: QueryFile): string {
  const oneLine = q.query
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, '').trim())
    .filter(Boolean)
    .join(' ')
  return `az graph query -q "${oneLine.replace(/"/g, '\\"')}" --first 1000 -o json > ${q.id}.json`
}
