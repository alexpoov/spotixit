// server/src/game/roomCode.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomRoomCode, generateUniqueRoomCode, normalizeRoomCode } from './roomCode.js'

test('codes are 4 letters without I and O', () => {
  for (let i = 0; i < 500; i++) {
    assert.match(randomRoomCode(), /^[A-HJ-NP-Z]{4}$/)
  }
})

test('a taken code is skipped', () => {
  let calls = 0
  const code = generateUniqueRoomCode(() => ++calls < 3) // first two attempts are "taken"
  assert.equal(calls, 3)
  assert.match(code, /^[A-Z]{4}$/)
})

test('gives up when everything is taken', () => {
  assert.throws(() => generateUniqueRoomCode(() => true, 5))
})

test('normalizes user input', () => {
  assert.equal(normalizeRoomCode(' abcd '), 'ABCD')
  assert.equal(normalizeRoomCode('ABC'), null)
  assert.equal(normalizeRoomCode('AB1D'), null)
  assert.equal(normalizeRoomCode('ABIO'), null)
  assert.equal(normalizeRoomCode(undefined), null)
})
