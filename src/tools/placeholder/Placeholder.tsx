import { ToolPage } from '@/components/tool-page'
import type { ToolDef } from '../registry'

export function Placeholder({ tool }: { tool: ToolDef }) {
  return (
    <ToolPage title={tool.title} description={tool.description}>
      <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">Not built yet. Planned for v{tool.release} in the build plan.</p>
    </ToolPage>
  )
}
