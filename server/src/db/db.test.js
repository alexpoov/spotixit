// server/src/db/db.test.js
// Tests for the migration runner. Run with `npm test` (Node's built-in test runner).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { openDatabase } from './index.js'

test('migrations create the schema and are applied only once', () => {
  const db = openDatabase(':memory:')
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name)
  for (const t of ['rooms', 'players', 'songs', 'rounds', 'votes', 'spotify_accounts', 'host_sessions']) {
    assert.ok(tables.includes(t), `missing table ${t}`)
  }
  const count = db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n
  // every .sql file in migrations/ is recorded exactly once
  assert.equal(count, fs.readdirSync('migrations').filter((f) => f.endsWith('.sql')).length)
})

test('foreign keys are enforced and deleting a room cascades', () => {
  const db = openDatabase(':memory:')
  const now = Date.now()
  const room = db.prepare(
    'INSERT INTO rooms (code, host_spotify_id, songs_per_player, created_at, last_activity) VALUES (?, ?, ?, ?, ?)',
  ).run('ABCD', 'host', 3, now, now)
  db.prepare('INSERT INTO players (room_id, token_hash, nickname, joined_at) VALUES (?, ?, ?, ?)')
    .run(room.lastInsertRowid, 'hash', 'Ann', now)

  // a player pointing to a room that does not exist must be rejected
  assert.throws(() => db.prepare('INSERT INTO players (room_id, token_hash, nickname, joined_at) VALUES (999, ?, ?, ?)').run('h2', 'Bob', now))

  db.prepare('DELETE FROM rooms WHERE id = ?').run(room.lastInsertRowid)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM players').get().n, 0)
})

test('nicknames are unique per room, ignoring case', () => {
  const db = openDatabase(':memory:')
  const now = Date.now()
  const id = db.prepare(
    'INSERT INTO rooms (code, host_spotify_id, songs_per_player, created_at, last_activity) VALUES (?, ?, ?, ?, ?)',
  ).run('ABCD', 'host', 3, now, now).lastInsertRowid
  const add = db.prepare('INSERT INTO players (room_id, token_hash, nickname, joined_at) VALUES (?, ?, ?, ?)')
  add.run(id, 'h1', 'Ann', now)
  assert.throws(() => add.run(id, 'h2', 'ANN', now))
})
