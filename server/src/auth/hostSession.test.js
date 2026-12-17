// server/src/auth/hostSession.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from '../db/index.js'
import { createHostSession, destroyHostSession, createHostAuth, HOST_COOKIE, HOST_SESSION_TTL_MS } from './hostSession.js'

function setup() {
  const db = openDatabase(':memory:')
  db.prepare('INSERT INTO spotify_accounts VALUES (?, ?, ?, ?, ?)').run('h', 'Host Name', 'x', 'y', 0)
  return db
}
const run = (mw, req) => {
  const res = { code: null, status(c) { this.code = c; return this }, json() { return this } }
  let next = false
  mw(req, res, () => { next = true })
  return { res, next }
}

test('a valid cookie gives the host, a missing / unknown / expired one gives 401', () => {
  const db = setup()
  const t0 = 1000
  const token = createHostSession(db, 'h', t0)

  const req = { cookies: { [HOST_COOKIE]: token } }
  assert.ok(run(createHostAuth(db, () => t0 + 5), req).next)
  assert.equal(req.hostAccount.displayName, 'Host Name')

  assert.equal(run(createHostAuth(db), { cookies: {} }).res.code, 401)
  assert.equal(run(createHostAuth(db), { cookies: { [HOST_COOKIE]: 'nope' } }).res.code, 401)
  assert.equal(run(createHostAuth(db, () => t0 + HOST_SESSION_TTL_MS + 1), req).res.code, 401)
})

test('logout destroys the session', () => {
  const db = setup()
  const token = createHostSession(db, 'h')
  destroyHostSession(db, token)
  assert.equal(run(createHostAuth(db), { cookies: { [HOST_COOKIE]: token } }).res.code, 401)
})

test('the raw session token is not stored', () => {
  const db = setup()
  const token = createHostSession(db, 'h')
  assert.notEqual(db.prepare('SELECT token_hash FROM host_sessions').get().token_hash, token)
})
