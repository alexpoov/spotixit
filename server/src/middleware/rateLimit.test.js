// server/src/middleware/rateLimit.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRateLimiter } from './rateLimit.js'

test('allows max requests per window, then blocks, then recovers', () => {
  let t = 0
  const limit = createRateLimiter({ windowMs: 1000, max: 2, now: () => t })
  const call = (ip) => {
    const res = { code: 200, headers: {}, set(k, v) { this.headers[k] = v; return this }, status(c) { this.code = c; return this }, json() { return this } }
    let passed = false
    limit({ ip }, res, () => { passed = true })
    return { passed, res }
  }
  assert.ok(call('a').passed)
  assert.ok(call('a').passed)
  const blocked = call('a')
  assert.equal(blocked.passed, false)
  assert.equal(blocked.res.code, 429)
  assert.ok(blocked.res.headers['Retry-After'])
  assert.ok(call('b').passed) // another address is not affected
  t = 1001
  assert.ok(call('a').passed) // new window
})
