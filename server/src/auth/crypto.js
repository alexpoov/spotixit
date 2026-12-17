// server/src/auth/crypto.js
// Encrypts the Host's Spotify tokens before they go into the database.
//
// AES-256-GCM: a standard "authenticated" cipher. Authenticated means that if
// somebody changes even one byte of the stored value, decrypting FAILS loudly
// instead of returning garbage.
// Stored format: "<iv>.<auth tag>.<ciphertext>", each part base64url.
//   * iv  = a fresh random number for every encryption (must never repeat with the same key)
//   * tag = the integrity check made by GCM

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/** @param {string} text  @param {Buffer} key 32 bytes */
export function encrypt(text, key) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.')
}

/** Throws if the value was tampered with or the key is wrong. */
export function decrypt(stored, key) {
  const [iv, tag, data] = stored.split('.').map((s) => Buffer.from(s, 'base64url'))
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}
