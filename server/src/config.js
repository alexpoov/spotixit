// server/src/config.js
// Reads and validates the settings from environment variables, in one place.
// If something required is missing we stop at startup with a clear message
// (variable NAMES only, never values) instead of failing in the middle of a login.

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

const REQUIRED = [
  'SPOTIFY_CLIENT_ID',
  'SPOTIFY_CLIENT_SECRET',
  'SPOTIFY_REDIRECT_URI',
  'TOKEN_ENCRYPTION_KEY',
]

export function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !env[name])
  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')} (see server/.env.example)`)
  }
  if (!/^[0-9a-fA-F]{64}$/.test(env.TOKEN_ENCRYPTION_KEY)) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 64 hex characters (generate with: openssl rand -hex 32)')
  }

  // Path under which the site is visible to browsers, e.g. "/spotixit" in
  // production, "" locally. Cookies need it, because the backend itself never
  // sees the prefix (nginx removes it).
  const basePath = (env.PUBLIC_BASE_PATH || '').replace(/\/+$/, '')

  return {
    port: Number(env.PORT) || 3000,
    // A game needs at least 3 people. For testing alone, put MIN_PLAYERS=1 in .env.
    minPlayers: Number(env.MIN_PLAYERS) || 3,
    maxPlayers: 12,
    // Folder with the avatar gifs picked by the user (see assets/avatars).
    avatarsDir: env.AVATARS_DIR || path.join(here, '..', '..', 'assets', 'avatars'),
    // Cover templates for the playlist, and the text file with funny playlist names.
    coversDir: env.COVERS_DIR || path.join(here, '..', '..', 'assets', 'covers'),
    namesFile: env.NAMES_FILE || path.join(here, '..', '..', 'assets', 'playlist-names.txt'),
    isProduction: env.NODE_ENV === 'production',
    spotify: {
      clientId: env.SPOTIFY_CLIENT_ID,
      clientSecret: env.SPOTIFY_CLIENT_SECRET,
      redirectUri: env.SPOTIFY_REDIRECT_URI,
    },
    encryptionKey: Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'hex'),
    // Where to send the browser after the Spotify login. Use 127.0.0.1, not
    // localhost, in dev: Spotify redirects to 127.0.0.1 and cookies must match.
    frontendUrl: env.FRONTEND_URL || 'http://127.0.0.1:5173/',
    basePath,
    cookiePath: basePath || '/',
  }
}
