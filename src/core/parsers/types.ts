export interface ParseWarning {
  /** 1-based row in the source, when known. */
  row?: number
  message: string
}

export interface ParseResult<T> {
  items: T[]
  warnings: ParseWarning[]
}
