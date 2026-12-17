// server/src/game/avatars.js
// Which avatars a player may choose.
//
// Real avatars are small gif/png/webp files the user puts into assets/avatars/.
// Until that folder has files, a built-in set of emoji is offered, so the game
// is playable right away. An avatar is stored as a plain string: either a file
// name ("cat.gif") or "emoji:🦊".

import fs from 'node:fs'

const FALLBACK_EMOJI = ['🦊', '🐸', '🐙', '🦄', '🐧', '🐢', '🦖', '🐝', '🦉', '🐳', '🦔', '🐼']
const IMAGE_EXT = /\.(gif|png|webp|jpe?g)$/i

export function listAvatars(dir) {
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => IMAGE_EXT.test(f)).sort()
  } catch {
    // folder does not exist yet: that's fine
  }
  return files.length > 0 ? files : FALLBACK_EMOJI.map((e) => `emoji:${e}`)
}

/** Is this value one of the allowed avatars? (Never trust what the browser sends.) */
export function isValidAvatar(dir, value) {
  return typeof value === 'string' && listAvatars(dir).includes(value)
}

/** A random allowed avatar, used when the player did not pick one. */
export function randomAvatar(dir) {
  const all = listAvatars(dir)
  return all[Math.floor(Math.random() * all.length)]
}
