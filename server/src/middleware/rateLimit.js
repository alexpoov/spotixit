// server/src/middleware/rateLimit.js
// A tiny "at most N requests per time window per IP address" limiter.
//
// Why: room codes are only 4 letters, so somebody could try thousands of codes
// per minute. A limit makes that pointless. Counters live in memory, which is
// fine for one server (they reset when the server restarts).

// `keyOf` decides WHO is counted. Default: the IP address. At a party everybody
// is behind the same wifi (= one IP), so for logged-in players we count per player.
export function createRateLimiter({ windowMs, max, now = () => Date.now(), keyOf = (req) => req.ip }) {
  const hits = new Map() // key -> { count, resetAt }

  return function rateLimit(req, res, next) {
    const t = now()
    // Drop expired entries now and then so the Map cannot grow forever.
    if (hits.size > 1000) {
      for (const [k, h] of hits) if (h.resetAt <= t) hits.delete(k)
    }

    const key = keyOf(req)
    let h = hits.get(key)
    if (!h || h.resetAt <= t) {
      h = { count: 0, resetAt: t + windowMs }
      hits.set(key, h)
    }
    h.count++

    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.resetAt - t) / 1000)))
      return res.status(429).json({ error: 'too many attempts, wait a bit' })
    }
    next()
  }
}
