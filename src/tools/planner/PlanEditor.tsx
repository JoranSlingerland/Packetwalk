import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { EditorState, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, highlightActiveLine, keymap, lineNumbers, placeholder, type DecorationSet } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { autocompletion, completionKeymap, type Completion, type CompletionContext } from '@codemirror/autocomplete'
import { SUBNET_PURPOSES } from '@/core/azure/subnet-rules'
import { parsePlan, type LineIssue } from '@/core/plan'

export interface PlanEditorHandle {
  /** Replaces the whole text as one undoable change. */
  setText: (text: string) => void
  /** Puts the cursor at the start of a line (0-based) and scrolls it into view. */
  goToLine: (line: number) => void
}

interface Props {
  value: string
  onChange: (text: string) => void
  issues: LineIssue[]
  /** The line the cursor is on (0-based), as it moves. */
  onCursorLine: (line: number) => void
  /** A line to mark, e.g. the one under the pointer in the map. */
  linkedLine?: number
}

// --- Highlighting from the plan's own parser, so colours match what the planner understood ---

const tokenMarks = Object.fromEntries(
  ['keyword', 'name', 'address', 'size', 'hosts', 'purpose', 'comment', 'invalid'].map((k) => [k, Decoration.mark({ class: `cm-pw-${k}` })]),
)

function highlight(state: EditorState): DecorationSet {
  const b = new RangeSetBuilder<Decoration>()
  const doc = parsePlan(state.doc.toString())
  for (const l of doc.lines) {
    const start = state.doc.line(l.line + 1).from
    for (const t of l.tokens) if (t.to > t.from) b.add(start + t.from, start + t.to, tokenMarks[t.kind]!)
  }
  return b.finish()
}

const syntax = StateField.define<DecorationSet>({
  create: highlight,
  update: (deco, tr) => (tr.docChanged ? highlight(tr.state) : deco),
  provide: (f) => EditorView.decorations.from(f),
})

// --- The line linked from the map ---

const setLinked = StateEffect.define<number | undefined>()
const linkedMark = Decoration.line({ class: 'cm-pw-linked' })
const linked = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes)
    for (const e of tr.effects)
      if (e.is(setLinked)) {
        const n = e.value
        deco = n !== undefined && n < tr.state.doc.lines ? Decoration.set([linkedMark.range(tr.state.doc.line(n + 1).from)]) : Decoration.none
      }
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

// --- Completion: keywords at the start of a line, Azure names, and purposes after a size ---

const KEYWORDS: Completion[] = [
  { label: 'supernet', type: 'keyword', detail: '10.20.0.0/16', info: 'The range networks are carved from' },
  { label: 'avoid', type: 'keyword', detail: '10.0.0.0/16 …', info: 'Ranges used elsewhere; nothing is placed on them' },
  { label: 'hub', type: 'keyword', detail: 'name /22', info: 'The hub network: spokes peer with it' },
  { label: 'spoke', type: 'keyword', detail: 'name /24', info: 'A spoke network, peered with the hub' },
  { label: 'vnet', type: 'keyword', detail: 'name 10.0.0.0/16', info: 'A network on its own' },
  { label: 'split into', type: 'keyword', detail: '4 or /26', info: 'Split the network into equal subnets' },
]
const NAMES: Completion[] = SUBNET_PURPOSES.filter((p) => p.requiredName).map((p) => ({
  label: p.requiredName!,
  type: 'variable',
  detail: `/${p.recommendedPrefix ?? p.minPrefix}`,
  info: p.label,
  apply: `${p.requiredName} /${p.recommendedPrefix ?? p.minPrefix}`,
}))
const PURPOSES: Completion[] = SUBNET_PURPOSES.filter((p) => p.id !== 'workload').map((p) => ({ label: p.id, type: 'type', info: p.label }))

function complete(ctx: CompletionContext) {
  const word = ctx.matchBefore(/[\w-]*/)
  if (!word || (word.from === word.to && !ctx.explicit)) return null
  const line = ctx.state.doc.lineAt(ctx.pos)
  const before = line.text.slice(0, word.from - line.from)
  if (!before.trim()) return { from: word.from, options: [...KEYWORDS, ...NAMES] }
  // After "name size", offer purposes.
  if (/^\s*\S+\s+\S+\s+$/.test(before) && !/^\s*(supernet|avoid|hub|spoke|vnet|split)\b/i.test(before)) return { from: word.from, options: PURPOSES }
  return null
}

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '0.875rem', backgroundColor: 'var(--card)', color: 'var(--foreground)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
  '.cm-content': { padding: '0.5rem 0', caretColor: 'var(--foreground)' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted-foreground)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in oklab, var(--accent) 55%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--foreground)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in oklab, var(--pair-blue) 30%, transparent) !important',
  },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
  '.cm-tooltip': { backgroundColor: 'var(--popover)', color: 'var(--popover-foreground)', border: '1px solid var(--border)', borderRadius: '0.375rem' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--accent-foreground)' },
  '.cm-completionDetail': { marginLeft: '0.75rem', color: 'var(--muted-foreground)', fontStyle: 'normal' },
  '.cm-diagnostic': { fontFamily: 'var(--font-sans)' },
  '.cm-placeholder': { color: 'var(--muted-foreground)' },
  // Colours follow the parser's tokens.
  '.cm-pw-keyword': { color: 'var(--pair-blue)', fontWeight: '700' },
  '.cm-pw-address': { color: 'var(--pair-green)' },
  '.cm-pw-size, .cm-pw-hosts': { color: 'var(--pair-orange)' },
  '.cm-pw-purpose': { color: 'var(--pair-brown)' },
  '.cm-pw-comment': { color: 'var(--muted-foreground)' },
  '.cm-pw-linked': { backgroundColor: 'color-mix(in oklab, var(--pair-blue) 14%, transparent)' },
})

// The site's CSP (style-src 'self') refuses the <style> tags CodeMirror adds to a page. In a shadow
// root it uses constructed stylesheets instead, which the CSP allows, so the editor lives in one.
const hostSheet = () => {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(':host { display: block; height: 100%; } .pw-editor { height: 100%; }')
  return sheet
}

/** The plan text, as a code editor. The page owns the text; every change goes through here so Ctrl+Z covers it. */
export const PlanEditor = forwardRef<PlanEditorHandle, Props>(function PlanEditor({ value, onChange, issues, onCursorLine, linkedLine }, ref) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const callbacks = useRef({ onChange, onCursorLine })
  // Kept current after each commit, never during render; runs before the editor can fire again.
  useLayoutEffect(() => {
    callbacks.current = { onChange, onCursorLine }
  })
  // The editor is made once, with the text it starts with; later values arrive through the effect below.
  const initial = useRef(value)

  useEffect(() => {
    const extensions: Extension[] = [
      lineNumbers(),
      lintGutter(),
      history(),
      highlightActiveLine(),
      autocompletion({ override: [complete], icons: false }),
      keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
      placeholder('10.0.0.0/24\nweb 100\napp 50'),
      syntax,
      linked,
      theme,
      EditorView.contentAttributes.of({ 'aria-label': 'Plan', spellcheck: 'false', autocapitalize: 'off', 'data-arrival-focus': '' }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) callbacks.current.onChange(u.state.doc.toString())
        if (u.selectionSet || u.docChanged) callbacks.current.onCursorLine(u.state.doc.lineAt(u.state.selection.main.head).number - 1)
      }),
    ]
    const shadow = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })
    shadow.adoptedStyleSheets = [hostSheet()]
    const parent = document.createElement('div')
    parent.className = 'pw-editor'
    shadow.replaceChildren(parent)
    const v = new EditorView({ parent, root: shadow, state: EditorState.create({ doc: initial.current, extensions }) })
    view.current = v
    return () => {
      v.destroy()
      view.current = null
    }
  }, [])

  // Text changed outside the editor (a link, Back, the page's controls): one undoable change.
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  useEffect(() => {
    const v = view.current
    if (!v) return
    const diagnostics: Diagnostic[] = issues.flatMap((i) => {
      if (i.line === undefined || i.line >= v.state.doc.lines) return []
      const l = v.state.doc.line(i.line + 1)
      return [{ from: l.from, to: Math.max(l.from, l.to), severity: i.severity, message: i.message }]
    })
    v.dispatch(setDiagnostics(v.state, diagnostics))
  }, [issues])

  useEffect(() => {
    view.current?.dispatch({ effects: setLinked.of(linkedLine) })
  }, [linkedLine])

  useImperativeHandle(ref, () => ({
    setText(text) {
      const v = view.current
      if (v && v.state.doc.toString() !== text) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } })
    },
    goToLine(line) {
      const v = view.current
      if (!v || line >= v.state.doc.lines) return
      const pos = v.state.doc.line(line + 1).from
      v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
      v.focus()
    },
  }))

  return <div ref={host} className="h-full min-h-64 overflow-hidden rounded-md border bg-card focus-within:ring-[3px] focus-within:ring-ring/50" />
})
