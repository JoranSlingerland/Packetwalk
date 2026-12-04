/** A fixed-window counter per client; enough to stop the server being used as a scanner. */
export class RateLimiter {
  private hits = new Map<string, { count: number; reset: number }>()
  private limit: number
  private windowMs: number

  constructor(limit: number, windowMs: number) {
    this.limit = limit
    this.windowMs = windowMs
  }

  /** Seconds to wait, or 0 when the request may go ahead. */
  take(client: string, now = Date.now()): number {
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k)
    const h = this.hits.get(client)
    if (!h || h.reset <= now) {
      this.hits.set(client, { count: 1, reset: now + this.windowMs })
      return 0
    }
    if (h.count >= this.limit) return Math.ceil((h.reset - now) / 1000)
    h.count++
    return 0
  }
}
