// server/src/spotify/trackIndex.js
// A short-term memory of the tracks that search results contained.
//
// When a player clicks "add", the browser sends only the track id. We take the
// title, artist, uri and length from THIS memory (filled from real Spotify
// answers), not from the browser. Otherwise a guest could send a made-up uri,
// and creating the playlist at the end of the game would fail for everybody.
// If the id is not in memory (server restarted, or too much time passed), the
// player just searches again.

const TTL_MS = 2 * 60 * 60 * 1000
const MAX_ENTRIES = 5000
const index = new Map() // trackId -> { track, expires }

export function rememberTracks(tracks, now = Date.now()) {
  for (const track of tracks) {
    index.delete(track.trackId) // re-insert, so it moves to the "newest" end of the Map
    index.set(track.trackId, { track, expires: now + TTL_MS })
  }
  // A Map remembers insertion order, so the first keys are the oldest.
  while (index.size > MAX_ENTRIES) index.delete(index.keys().next().value)
}

export function lookupTrack(trackId, now = Date.now()) {
  const hit = index.get(trackId)
  if (!hit) return null
  if (hit.expires < now) { index.delete(trackId); return null }
  return hit.track
}
