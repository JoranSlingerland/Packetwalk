/**
 * Click-through explainers: how a protocol works, one step at a time. Each
 * step adds messages to a sequence diagram and points at the header fields it
 * talks about. Content only; the page draws it.
 */

/** One field of a header, drawn on a 32-bit-wide grid like the RFCs do. */
export interface HeaderField {
  key: string
  /** Shown in the cell; keep it short for narrow fields. */
  name: string
  bits: number
  /** Full name, when the cell shows an abbreviation (e.g. S for SYN). */
  long?: string
  /** What the field is for, shown when a step points at it. */
  note: string
  /** Present only when a flag says so (GRE's key, for example). */
  optional?: boolean
}

export interface HeaderLayout {
  id: string
  name: string
  /** Fixed part, in order; adds up to whole 32-bit rows. */
  fields: HeaderField[]
  /** What follows the fixed part and varies in length, such as options or a trailer. */
  after?: { key: string; name: string; note: string }[]
  reference: string
}

/** An arrow in the sequence diagram, between two actors (indexes into the walkthrough's actors). */
export interface Message {
  from: number
  to: number
  label: string
  /** Drawn as lost on the way, e.g. a dropped segment. */
  lost?: boolean
}

export interface Step {
  title: string
  /** Paragraphs. */
  text: string[]
  /** Arrows this step adds; earlier steps' arrows stay, greyed. */
  messages?: Message[]
  /** The header this step points at, with the fields it is about and example values. */
  header?: { id: string; highlight: string[]; values?: Record<string, string> }
}

export interface Walkthrough {
  id: string
  name: string
  /** Long name, e.g. Transmission Control Protocol. */
  full: string
  /** IP protocol number, or undefined for IPv4 and IPv6 themselves. */
  number?: number
  /** OSI layer it works at. */
  layer: number
  summary: string
  actors: string[]
  steps: Step[]
  /** What is different in an Azure virtual network. */
  azure?: string
  reference: string
}
