// server/src/auth/playerToken.js
// Player identity without passwords or accounts.
//
// When somebody joins a room the server makes a long random token and sends it
// to the browser, which keeps it in localStorage. The browser sends it back in
// the `Authorization: Bearer <token>` header with every request, and that is how
// the server knows "this is Ann" even after a refresh. It works like a Flask
// session cookie, just stored and sent explicitly.
//
// We save only the SHA-256 hash of the token in the database: if the database
// leaks, nobody can use the hashes to act as a player. (A fast hash is fine
// here, because the token is 256 random bits, not a human-chosen password.)

import { randomBytes, createHash } from 'node:crypto'

/** A new secret token, 43 URL-safe characters. Give it to the player, never store it. */
export function generatePlayerToken() {
  return randomBytes(32).toString('base64url')
}

/** What we store and look up in the database. */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}
