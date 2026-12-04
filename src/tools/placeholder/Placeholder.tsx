import { ToolPage } from '@/components/tool-page'
import type { ToolDef } from '../registry'

export function Placeholder({ tool }: { tool: ToolDef }) {
  return (
    <ToolPage title={tool.title} description={tool.description}>
      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Not built yet. Planned for v{tool.release} in the build plan.</p>
    </ToolPage>
  )
}
