// server/src/game/roomCode.js
// Generates the 4 letter code people type to join a room (like Jackbox / Kahoot).

import { randomInt } from 'node:crypto'

// Letters only, without I and O: they are easy to confuse with 1 and 0
// when somebody reads the code aloud or types it on a phone.
// 24 letters ^ 4 positions = 331 776 possible codes - plenty for a few rooms alive at once.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'

/** One random code. Uses crypto's randomInt (not Math.random) so codes are not guessable. */
export function randomRoomCode() {
  let code = ''
  for (let i = 0; i < 4; i++) {
    code += ALPHABET[randomInt(ALPHABET.length)]
  }
  return code
}

/**
 * A random code that is not used yet.
 * @param {(code: string) => boolean} isTaken asks the database whether the code exists
 */
export function generateUniqueRoomCode(isTaken, maxTries = 20) {
  for (let i = 0; i < maxTries; i++) {
    const code = randomRoomCode()
    if (!isTaken(code)) return code
  }
  throw new Error('could not find a free room code')
}

/** Normalizes what the user typed: " abcd " -> "ABCD". Returns null if it cannot be a code. */
export function normalizeRoomCode(input) {
  const code = String(input ?? '').trim().toUpperCase()
  return /^[A-HJ-NP-Z]{4}$/.test(code) ? code : null
}
