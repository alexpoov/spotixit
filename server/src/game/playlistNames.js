// server/src/game/playlistNames.js
// The "rolling dice" for playlist names: a random line from assets/playlist-names.txt.
// The file is read on every call, so the user can edit it without restarting the server.

import fs from 'node:fs'

const FALLBACK = 'Guess Who Picked This'
export const MAX_NAME_LENGTH = 100

export function listNames(file) {
  try {
    return fs.readFileSync(file, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => [...line].slice(0, MAX_NAME_LENGTH).join(''))
  } catch {
    return []
  }
}

export function randomName(file) {
  const names = listNames(file)
  return names.length ? names[Math.floor(Math.random() * names.length)] : FALLBACK
}
