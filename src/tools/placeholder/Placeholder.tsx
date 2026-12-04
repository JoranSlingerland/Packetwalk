import type { ToolDef } from '../registry'

export function Placeholder({ tool }: { tool: ToolDef }) {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl font-semibold">{tool.title}</h1>
      <p className="text-muted-foreground">{tool.description}</p>
      <p className="text-muted-foreground text-sm">Not built yet. Planned for v{tool.release}.</p>
    </div>
  )
}
