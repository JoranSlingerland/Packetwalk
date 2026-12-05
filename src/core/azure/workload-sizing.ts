import { AZURE_IPV4_MIN_PREFIX, AZURE_RESERVED_PER_SUBNET, AZURE_RULES_SOURCES } from './subnet-rules'

export type WorkloadId =
  'aks-cni' | 'aks-overlay' | 'aks-dynamic' | 'aks-kubenet' | 'app-service' | 'container-apps' | 'container-apps-consumption' | 'sql-mi' | 'postgres-flex'

export interface SizingInput {
  key: string
  label: string
  default: number
  min: number
  max: number
  help?: string
}

export interface SizedRange {
  /** A short name for the planner, e.g. snet-aks-nodes. */
  name: string
  label: string
  /** Addresses the workload needs. */
  needed: number
  prefix: number
  /** An Azure subnet loses 5 addresses; a pod CIDR outside the VNet doesn't. */
  azureSubnet: boolean
  /** Why it's this size, in a sentence. */
  why: string
  delegation?: string
}

export interface SizingResult {
  ranges: SizedRange[]
  notes: string[]
  warnings: string[]
}

export interface Workload {
  id: WorkloadId
  label: string
  group: 'AKS' | 'App platforms' | 'Databases'
  inputs: SizingInput[]
  size: (v: Record<string, number>) => SizingResult
  sources: string[]
}

/** Smallest prefix with room for `needed` addresses (plus Azure's 5 for a subnet), but no smaller than `minPrefix`. */
export function prefixFor(needed: number, { azureSubnet = true, minPrefix = AZURE_IPV4_MIN_PREFIX } = {}): number {
  const total = BigInt(Math.max(needed, 0)) + (azureSubnet ? AZURE_RESERVED_PER_SUBNET : 0n)
  let prefix = 32
  while (prefix > 0 && 1n << BigInt(32 - prefix) < total) prefix--
  return Math.min(prefix, minPrefix)
}

const usable = (prefix: number, azureSubnet: boolean) => 2 ** (32 - prefix) - (azureSubnet ? Number(AZURE_RESERVED_PER_SUBNET) : 0)

const nodes = (help = 'The most nodes the cluster scales to, across its node pools on this subnet'): SizingInput => ({
  key: 'nodes',
  label: 'Nodes (at most)',
  default: 50,
  min: 1,
  max: 5000,
  help,
})
const surge: SizingInput = { key: 'surge', label: 'Max surge nodes', default: 1, min: 0, max: 1000, help: 'Extra nodes during an upgrade; AKS defaults to 1' }
const pods = (def: number): SizingInput => ({
  key: 'pods',
  label: 'Max pods per node',
  default: def,
  min: 10,
  max: 250,
  help: `AKS default here is ${def}; up to 250`,
})

const nodeSubnet = (n: number, why: string): SizedRange => ({
  name: 'snet-aks-nodes',
  label: 'Node subnet',
  needed: n,
  prefix: prefixFor(n),
  azureSubnet: true,
  why,
})

export const WORKLOADS: Workload[] = [
  {
    id: 'aks-overlay',
    label: 'AKS, Azure CNI Overlay',
    group: 'AKS',
    inputs: [nodes(), surge, pods(250)],
    size: (v) => {
      const n = v.nodes! + v.surge!
      const podNeeded = n * 256
      return {
        ranges: [
          nodeSubnet(n, `One address per node: ${v.nodes} nodes + ${v.surge} surge`),
          {
            name: 'pod-cidr',
            label: 'Pod CIDR (outside the VNet)',
            needed: podNeeded,
            prefix: prefixFor(podNeeded, { azureSubnet: false, minPrefix: 32 }),
            azureSubnet: false,
            why: `Each node gets a /24 for its pods: ${n} × 256`,
          },
        ],
        notes: [
          'Pods get addresses from the overlay pod CIDR, not the VNet; the default is 10.244.0.0/16',
          'Keep the pod CIDR clear of the VNet and anything it routes to',
        ],
        warnings: [],
      }
    },
    sources: [AZURE_RULES_SOURCES.aksIpPlanning, AZURE_RULES_SOURCES.aksOverlay],
  },
  {
    id: 'aks-cni',
    label: 'AKS, Azure CNI (pods in the node subnet)',
    group: 'AKS',
    inputs: [nodes(), surge, pods(30)],
    size: (v) => {
      const n = v.nodes! + v.surge!
      const needed = n + n * v.pods!
      return {
        ranges: [
          {
            ...nodeSubnet(needed, ''),
            label: 'Node and pod subnet',
            why: `(${v.nodes} nodes + ${v.surge} surge) + (${n} × ${v.pods} pods)`,
          },
        ],
        notes: ['Every pod takes an address from this subnet, reserved up front per node', "The node pool's subnet can't be delegated"],
        warnings: [],
      }
    },
    sources: [AZURE_RULES_SOURCES.aksIpPlanning],
  },
  {
    id: 'aks-dynamic',
    label: 'AKS, Azure CNI with dynamic pod IPs (pod subnet)',
    group: 'AKS',
    inputs: [nodes(), surge, pods(110)],
    size: (v) => {
      const n = v.nodes! + v.surge!
      const perNode = Math.ceil(v.pods! / 16) * 16
      const podNeeded = n * perNode
      const podPrefix = prefixFor(podNeeded)
      return {
        ranges: [
          nodeSubnet(n, `One address per node: ${v.nodes} nodes + ${v.surge} surge`),
          {
            name: 'snet-aks-pods',
            label: 'Pod subnet',
            needed: podNeeded,
            prefix: podPrefix,
            azureSubnet: true,
            why: `Addresses go to nodes in batches of 16: ${n} nodes × ${perNode} (${v.pods} pods rounded up to 16s), the most it can hold`,
          },
        ],
        notes: ['Pods take VNet addresses from their own subnet, handed out per node as needed', 'Also allow for scaling beyond today'],
        warnings: podPrefix < 16 ? ['Dynamic IP allocation supports pod subnets up to /16: split across node pools, or use Overlay'] : [],
      }
    },
    sources: [AZURE_RULES_SOURCES.aksIpPlanning, AZURE_RULES_SOURCES.aksDynamicIp],
  },
  {
    id: 'aks-kubenet',
    label: 'AKS, kubenet',
    group: 'AKS',
    inputs: [nodes(), surge, pods(110)],
    size: (v) => {
      const n = v.nodes! + v.surge!
      return {
        ranges: [
          nodeSubnet(n, `One address per node: ${v.nodes} nodes + ${v.surge} surge`),
          {
            name: 'pod-cidr',
            label: 'Pod CIDR (outside the VNet)',
            needed: n * 256,
            prefix: prefixFor(n * 256, { azureSubnet: false, minPrefix: 32 }),
            azureSubnet: false,
            why: `Each node gets a /24 for its pods: ${n} × 256`,
          },
        ],
        notes: ['Pods sit behind node NAT; the default pod CIDR is 10.244.0.0/16'],
        warnings: ['Kubenet for AKS is retired on 31 March 2028: plan new clusters on Azure CNI Overlay'],
      }
    },
    sources: [AZURE_RULES_SOURCES.aksKubenet],
  },
  {
    id: 'app-service',
    label: 'App Service VNet integration',
    group: 'App platforms',
    inputs: [{ key: 'instances', label: 'Instances (at most)', default: 10, min: 1, max: 100, help: 'Across the plans sharing this subnet' }],
    size: (v) => {
      const needed = v.instances! * 2
      return {
        ranges: [
          {
            name: 'snet-appsvc',
            label: 'Integration subnet',
            needed,
            prefix: prefixFor(needed, { minPrefix: 28 }),
            azureSubnet: true,
            why: `Microsoft recommends double the planned maximum scale: ${v.instances} × 2, at least /28`,
            delegation: 'Microsoft.Web/serverFarms',
          },
        ],
        notes: [
          'Scaling up or down briefly doubles the addresses a plan uses, and platform upgrades need free addresses too',
          'A /26 covers the maximum scale of one multitenant plan',
          'A subnet created from the portal must be /27 or larger',
        ],
        warnings: [],
      }
    },
    sources: [AZURE_RULES_SOURCES.appServiceVnet],
  },
  {
    id: 'container-apps',
    label: 'Container Apps, workload profiles environment',
    group: 'App platforms',
    inputs: [{ key: 'ips', label: 'Addresses for apps', default: 20, min: 0, max: 5000, help: 'What your workload profile nodes and apps will use' }],
    size: (v) => {
      const needed = 12 + v.ips!
      return {
        ranges: [
          {
            name: 'snet-aca',
            label: 'Environment subnet',
            needed,
            prefix: prefixFor(needed, { minPrefix: 27 }),
            azureSubnet: true,
            why: `Container Apps reserves 12 addresses, plus ${v.ips} for your apps; at least /27`,
            delegation: 'Microsoft.App/environments',
          },
        ],
        notes: [],
        warnings: [],
      }
    },
    sources: [AZURE_RULES_SOURCES.containerAppsVnet],
  },
  {
    id: 'container-apps-consumption',
    label: 'Container Apps, consumption-only environment',
    group: 'App platforms',
    inputs: [],
    size: () => ({
      ranges: [
        {
          name: 'snet-aca',
          label: 'Environment subnet',
          needed: 60,
          prefix: 23,
          azureSubnet: true,
          why: 'The minimum is /23; the runtime reserves at least 60 addresses for infrastructure',
        },
      ],
      notes: ['This subnet must not be delegated to any service, Microsoft.App/environments included'],
      warnings: [],
    }),
    sources: [AZURE_RULES_SOURCES.containerAppsVnet],
  },
  {
    id: 'sql-mi',
    label: 'SQL Managed Instance',
    group: 'Databases',
    inputs: [
      { key: 'gp', label: 'General Purpose instances', default: 2, min: 0, max: 100 },
      { key: 'bc', label: 'Business Critical instances', default: 0, min: 0, max: 100 },
      { key: 'bczr', label: '…of which zone-redundant', default: 0, min: 0, max: 100 },
      { key: 'vmg', label: 'VM groups', default: 1, min: 0, max: 100, help: 'Hardware or maintenance-window combinations in the subnet' },
    ],
    size: (v) => {
      const needed = 5 + v.gp! * 4 + v.bc! * 10 + v.bczr! * 2 + v.vmg! * 8
      return {
        ranges: [
          {
            name: 'snet-sqlmi',
            label: 'Managed Instance subnet',
            // The formula already counts Azure's 5 reserved addresses.
            needed: needed - 5,
            prefix: prefixFor(needed - 5, { minPrefix: 27 }),
            azureSubnet: true,
            why: `5 + ${v.gp}×4 + ${v.bc}×10 + ${v.bczr}×2 + ${v.vmg}×8 = ${needed} addresses; at least /27`,
          },
        ],
        notes: ['Microsoft advises a larger subnet than the minimum, to leave room for growth'],
        warnings: v.bczr! > v.bc! ? ['More zone-redundant instances than Business Critical ones'] : [],
      }
    },
    sources: [AZURE_RULES_SOURCES.sqlMiSubnet],
  },
  {
    id: 'postgres-flex',
    label: 'PostgreSQL flexible server (private access)',
    group: 'Databases',
    inputs: [],
    size: () => ({
      ranges: [
        {
          name: 'snet-psql',
          label: 'Delegated subnet',
          needed: 11,
          prefix: 28,
          azureSubnet: true,
          why: 'The smallest allowed is /28 (11 usable); a server with high availability uses 4 addresses',
          delegation: 'Microsoft.DBforPostgreSQL/flexibleServers',
        },
      ],
      notes: [],
      warnings: ["The subnet can't grow once resources are in it: size it for every server you'll add"],
    }),
    sources: [AZURE_RULES_SOURCES.postgresFlexNetworking],
  },
]

export const workloadById = (id: string): Workload => WORKLOADS.find((w) => w.id === id) ?? WORKLOADS[0]!

/** Inputs clamped to their limits, missing ones at their defaults. */
export function readInputs(w: Workload, raw: Record<string, string | undefined>): Record<string, number> {
  return Object.fromEntries(
    w.inputs.map((i) => {
      const n = Number(raw[i.key])
      return [i.key, raw[i.key] !== undefined && raw[i.key] !== '' && Number.isFinite(n) ? Math.min(i.max, Math.max(i.min, Math.round(n))) : i.default]
    }),
  )
}

export const usableIn = usable
