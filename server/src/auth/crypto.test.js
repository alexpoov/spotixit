// server/src/auth/crypto.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { encrypt, decrypt } from './crypto.js'

const key = randomBytes(32)

test('encrypt then decrypt gives the original text', () => {
  assert.equal(decrypt(encrypt('refresh-token-ąę-🎵', key), key), 'refresh-token-ąę-🎵')
})

test('the same text encrypts differently every time', () => {
  assert.notEqual(encrypt('same', key), encrypt('same', key))
})

test('a wrong key or a changed value fails', () => {
  const stored = encrypt('secret', key)
  assert.throws(() => decrypt(stored, randomBytes(32)))
  const [iv, tag, data] = stored.split('.')
  const flipped = (data[0] === 'A' ? 'B' : 'A') + data.slice(1)
  assert.throws(() => decrypt([iv, tag, flipped].join('.'), key))
})
