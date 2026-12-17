// server/src/spotify/api.js
// One small client for api.spotify.com, acting on behalf of one logged-in Host.
// Everything the game needs from Spotify goes through here, so token refresh,
// rate limits (429) and error handling live in ONE place.
//
// Endpoint paths follow Spotify's Feb 2026 changes (/me/playlists,
// /playlists/{id}/items, search limit max 10). Spotify's docs are the source of
// truth: if a call suddenly returns 403/404, check the changelog and fix the
// path in this file only.

import { getValidAccessToken } from './auth.js'

const API = 'https://api.spotify.com/v1'
const MAX_SEARCH_LIMIT = 10        // Spotify's cap for search page size
const MAX_ITEMS_PER_ADD = 100      // Spotify's cap for adding to a playlist in one call
const MAX_COVER_BASE64_BYTES = 256 * 1024
const MAX_RETRY_WAIT_SEC = 10      // if Spotify asks us to wait longer, we fail instead of hanging

/** Anything that went wrong while calling the API. `status` is the HTTP status. */
export class SpotifyApiError extends Error {
  constructor(status, message, { reason, retryAfterSec } = {}) {
    super(message)
    this.status = status
    this.reason = reason            // e.g. 'NO_ACTIVE_DEVICE'
    this.retryAfterSec = retryAfterSec
  }
}

// ---- tiny in-memory cache for search results --------------------------------
// People retype and backspace a lot; the same query within a few minutes does
// not need another call (the API quota is shared by the whole app).
class TtlCache {
  constructor(ttlMs, maxEntries) {
    this.ttlMs = ttlMs
    this.maxEntries = maxEntries
    this.map = new Map()
  }
  get(key, now) {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (hit.expires < now) { this.map.delete(key); return undefined }
    return hit.value
  }
  set(key, value, now) {
    this.map.set(key, { value, expires: now + this.ttlMs })
    // A Map remembers insertion order, so the first key is the oldest: drop it when full.
    if (this.map.size > this.maxEntries) this.map.delete(this.map.keys().next().value)
  }
}
const sharedSearchCache = new TtlCache(5 * 60 * 1000, 200)

/**
 * @param {object} deps
 * @param {import('better-sqlite3').Database} deps.db
 * @param {object} deps.config            from loadConfig()
 * @param {string} deps.hostSpotifyId     whose account we act as
 * @param {Function} [deps.fetchFn]       replaceable in tests
 * @param {Function} [deps.sleep]         replaceable in tests (waiting out a 429)
 * @param {() => number} [deps.now]
 */
export function createSpotifyClient({
  db, config, hostSpotifyId,
  fetchFn = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  searchCache = sharedSearchCache,
}) {
  /** The one function that really talks to Spotify; everything below uses it. */
  async function request(method, path, { query, json, rawBody, contentType, retries = 2 } = {}) {
    const token = await getValidAccessToken(db, config, hostSpotifyId, { fetchFn, now })

    const url = new URL(API + path)
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v)

    const headers = { Authorization: `Bearer ${token}` }
    let body
    if (json !== undefined) { body = JSON.stringify(json); headers['Content-Type'] = 'application/json' }
    if (rawBody !== undefined) { body = rawBody; headers['Content-Type'] = contentType }

    const res = await fetchFn(url, { method, headers, body })

    // 429 = "too many requests". Retry-After says how many seconds to wait.
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 1
      if (retries > 0 && wait <= MAX_RETRY_WAIT_SEC) {
        await sleep(wait * 1000)
        return request(method, path, { query, json, rawBody, contentType, retries: retries - 1 })
      }
      throw new SpotifyApiError(429, 'Spotify rate limit reached', { retryAfterSec: wait })
    }

    // Answers can be empty (204) - so read text first, parse only if there is some.
    const text = await res.text()
    const data = text ? safeParse(text) : null

    if (!res.ok) {
      const err = data?.error
      throw new SpotifyApiError(res.status, err?.message || `Spotify returned ${res.status}`, { reason: err?.reason })
    }
    return data
  }

  return {
    request, // exposed for rarely used calls

    /** Search tracks. Returns a simplified list: only what our UI needs. */
    async searchTracks(query, limit = MAX_SEARCH_LIMIT) {
      const q = query.trim()
      if (q.length < 2) return []
      const size = Math.min(limit, MAX_SEARCH_LIMIT)
      const key = `${hostSpotifyId}|${q.toLowerCase()}|${size}`

      const cached = searchCache.get(key, now())
      if (cached) return cached

      // market=from_token: results are judged against the Host's country,
      // so `is_playable` tells us if the Host can really play the track.
      const data = await request('GET', '/search', { query: { q, type: 'track', limit: size, market: 'from_token' } })
      const tracks = (data?.tracks?.items ?? []).filter((t) => t && t.is_playable !== false).map(simplifyTrack)
      searchCache.set(key, tracks, now())
      return tracks
    },

    /** New playlist on the Host's account. Public, so friends can open the link. */
    async createPlaylist(name, description = '') {
      const p = await request('POST', '/me/playlists', { json: { name, description, public: true } })
      return { id: p.id, url: p.external_urls?.spotify, uri: p.uri }
    },

    /** Adds tracks in the given order (the play order!), 100 per request. */
    async addItems(playlistId, uris) {
      for (let i = 0; i < uris.length; i += MAX_ITEMS_PER_ADD) {
        await request('POST', `/playlists/${playlistId}/items`, { json: { uris: uris.slice(i, i + MAX_ITEMS_PER_ADD) } })
      }
    },

    /**
     * Makes the playlist contain EXACTLY these tracks, in this order: the first
     * 100 replace whatever was there (PUT), the rest are appended (POST).
     * Safe to repeat after a failure, which plain "add" is not (it would duplicate).
     */
    async setItems(playlistId, uris) {
      await request('PUT', `/playlists/${playlistId}/items`, { json: { uris: uris.slice(0, MAX_ITEMS_PER_ADD) } })
      for (let i = MAX_ITEMS_PER_ADD; i < uris.length; i += MAX_ITEMS_PER_ADD) {
        await request('POST', `/playlists/${playlistId}/items`, { json: { uris: uris.slice(i, i + MAX_ITEMS_PER_ADD) } })
      }
    },

    /** @param {Buffer} jpeg  JPEG image; Spotify wants it base64-encoded, at most 256 KB */
    async uploadCover(playlistId, jpeg) {
      const base64 = jpeg.toString('base64')
      if (base64.length > MAX_COVER_BASE64_BYTES) {
        throw new SpotifyApiError(413, 'cover image is too big (max 256 KB after base64)')
      }
      await request('PUT', `/playlists/${playlistId}/images`, { rawBody: base64, contentType: 'image/jpeg' })
    },

    /** The Host's devices (phone, speaker, ...) that Spotify currently knows about. */
    async getDevices() {
      const data = await request('GET', '/me/player/devices')
      return (data?.devices ?? []).map((d) => ({ id: d.id, name: d.name, type: d.type, isActive: d.is_active }))
    },

    /** Moves playback to a device (without starting music). */
    transferPlayback(deviceId) {
      return request('PUT', '/me/player', { json: { device_ids: [deviceId], play: false } })
    },

    /**
     * Plays the whole playlist from its first song, shuffle and repeat OFF.
     *
     * Only the final "play" is essential. Making the device active first, and
     * turning shuffle / repeat off, are best effort: some devices (smart
     * speakers, for example) refuse those commands with a 403, and the game
     * works anyway - rounds follow whatever song is detected, not the order.
     * Returns the names of the things that could not be set.
     */
    async startPlaylist(deviceId, playlistId) {
      const notSet = []
      const bestEffort = async (name, run) => {
        try {
          await run()
        } catch (err) {
          console.error(`spotify: could not ${name}: ${err.status} ${err.reason ?? ''} ${err.message}`)
          notSet.push(name)
        }
      }

      await bestEffort('activate the device', () => request('PUT', '/me/player', { json: { device_ids: [deviceId], play: false } }))
      await bestEffort('turn shuffle off', () => request('PUT', '/me/player/shuffle', { query: { state: 'false', device_id: deviceId } }))
      await bestEffort('turn repeat off', () => request('PUT', '/me/player/repeat', { query: { state: 'off', device_id: deviceId } }))

      await request('PUT', '/me/player/play', {
        query: { device_id: deviceId },
        json: { context_uri: `spotify:playlist:${playlistId}`, offset: { position: 0 } },
      })
      return { notSet }
    },

    /** Skips to the next song of the playlist. */
    skipNext(deviceId) {
      return request('POST', '/me/player/next', { query: { device_id: deviceId } })
    },

    pause(deviceId) {
      return request('PUT', '/me/player/pause', { query: { device_id: deviceId } })
    },

    /** What is playing right now, or null when nothing is. */
    async getNowPlaying() {
      const data = await request('GET', '/me/player', { query: { additional_types: 'track' } })
      if (!data || !data.item) return null // 204 = no active playback
      return {
        isPlaying: data.is_playing,
        trackId: data.item.id,
        uri: data.item.uri,
        progressMs: data.progress_ms,
        durationMs: data.item.duration_ms,
        deviceId: data.device?.id ?? null,
        contextUri: data.context?.uri ?? null,
      }
    },
  }
}

function safeParse(text) {
  try { return JSON.parse(text) } catch { return null }
}

// Spotify's track object is huge; keep the few fields we use.
function simplifyTrack(t) {
  const images = t.album?.images ?? []
  return {
    trackId: t.id,
    uri: t.uri,
    title: t.name,
    artist: (t.artists ?? []).map((a) => a.name).join(', '),
    // Spotify lists images from largest to smallest; the middle one (~300px) is plenty for a phone list.
    albumArt: images[1]?.url ?? images[0]?.url ?? null,
    durationMs: t.duration_ms,
  }
}
