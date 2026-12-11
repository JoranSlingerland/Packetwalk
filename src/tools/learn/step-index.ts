/** The 1-based step in the URL as a 0-based index, kept within 0..count-1. */
export function stepIndex(raw: string, count: number): number {
  const n = Number.parseInt(raw, 10)
  return Number.isInteger(n) ? Math.min(Math.max(n, 1), count) - 1 : 0
}
