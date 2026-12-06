import type { PlanLayout } from '@/core/plan'

export interface PlannerContext {
  text: string
  layout: PlanLayout
  relayout: (text: string) => PlanLayout
  /** Puts new plan text in the editor, as one undoable change. */
  apply: (text: string) => void
  /** The line under the cursor or the pointer. */
  activeLine?: number
  setHoverLine: (line: number | undefined) => void
  goToLine: (line: number) => void
}

export const GENERIC_COLORS = ['bg-pair-green/80', 'bg-pair-blue/80', 'bg-pair-orange/80', 'bg-pair-brown/80']
export const ROLE_COLOR = { hub: 'bg-pair-blue/80', spoke: 'bg-pair-green/80', vnet: 'bg-pair-brown/75', network: 'bg-pair-brown/75' } as const
export const ROLE_LABEL = { hub: 'Hub', spoke: 'Spoke', vnet: 'VNet', network: 'Network' } as const

export const fmt = (n: bigint) => n.toLocaleString('en-US')
export const pct = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 10000n) / whole) / 100)
