// server/src/game/roomState.js
// Builds the "snapshot" of a room that is sent to every browser.
//
// The browsers never assemble state from many small updates: after ANY change
// the server sends the complete current state. That is simple, and it is also
// why a reconnecting phone can never be out of sync - the first message it
// receives after reconnecting is the full truth.
//
// The snapshot is the same for everybody EXCEPT for the small `you` block, which
// holds things only this player may know (e.g. "you added the song that is
// playing", "your vote").
//
// SECRETS: while a round is being voted on, nothing here says who added the
// song. That information appears only in `game.reveal`, after voting is closed.

import { loadAwards } from './awards.js'

export function buildRoomState(db, config, roomId, isOnline = () => false, viewerId = null, now = Date.now()) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId)
  if (!room) return null

  const players = db.prepare(
    'SELECT id, nickname, avatar, is_host, locked FROM players WHERE room_id = ? ORDER BY id',
  ).all(roomId)

  const state = {
    code: room.code,
    status: room.status,
    minPlayers: config.minPlayers,
    playlistUrl: room.playlist_url, // set once the playlist exists
    playlistCover: !!db.prepare('SELECT 1 FROM room_covers WHERE room_id = ?').get(roomId), // is there a cover picture to show?
    settings: {
      songsPerPlayer: room.songs_per_player,
      showTitle: room.show_title === 1,
      showArtist: room.show_artist === 1,
      showCover: room.show_cover === 1,
      playlistName: room.playlist_name,
    },
    players: players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      avatar: p.avatar,
      isHost: p.is_host === 1,
      locked: p.locked === 1,
      online: isOnline(p.id), // has an open live connection right now
    })),
  }

  if (room.status === 'playing' || room.status === 'finished') {
    state.game = buildGame(db, room, now)
    state.you = buildYou(db, room, viewerId)
  }
  return state
}

const ROUND_WITH_SONG = `
  SELECT r.id, r.number, r.started_at, r.deadline_at, r.song_ends_at, r.outcome, r.paused_remaining_ms,
         s.player_id AS author_id, s.spotify_track_id AS track_id, s.title, s.artist, s.album_art, s.duration_ms
  FROM rounds r JOIN songs s ON s.id = r.song_id
  WHERE r.room_id = ? AND r.closed = ?
  ORDER BY r.number DESC LIMIT 1`

function buildGame(db, room, now) {
  const open = db.prepare(ROUND_WITH_SONG).get(room.id, 0)
  const last = db.prepare(ROUND_WITH_SONG).get(room.id, 1)
  const totalRounds = db.prepare('SELECT COUNT(*) AS n FROM songs WHERE room_id = ?').get(room.id).n

  let phase
  if (room.status === 'finished') phase = 'finished'
  else if (!room.playback_started_at) phase = 'setup'      // the Host has to choose a speaker
  else if (open) phase = 'voting'
  else if (last) phase = 'reveal'                           // between two songs: results of the last one
  else phase = 'waiting'                                    // music started, first song not seen yet

  // The ranking: most points first. `guessed` = how many songs the player guessed right;
  // it breaks ties (more correct guesses ranks higher). Players equal in both share a rank.
  const standing = db.prepare(`
    SELECT p.id AS playerId,
           COALESCE(SUM(rp.points), 0) AS points,
           (SELECT COUNT(*) FROM votes v
              JOIN rounds r ON r.id = v.round_id AND r.closed = 1
              JOIN songs s ON s.id = r.song_id
             WHERE v.voter_id = p.id AND v.voted_for_id = s.player_id) AS guessed
    FROM players p LEFT JOIN round_points rp ON rp.player_id = p.id
    WHERE p.room_id = ?
    GROUP BY p.id
    ORDER BY points DESC, guessed DESC, p.id`).all(room.id)

  const game = {
    phase,
    serverNow: now, // clients use it to correct for a wrong clock on the phone
    paused: room.playback_paused === 1,
    foreignSong: room.playback_foreign === 1, // Spotify plays something that is not from the playlist (informative)
    totalRounds,
    standing,
    round: null,
    reveal: null,
    awards: room.status === 'finished' ? loadAwards(db, room.id) : null,
  }

  if (open) {
    const voted = db.prepare('SELECT voter_id AS id FROM votes WHERE round_id = ?').all(open.id).map((v) => v.id)
    game.round = {
      number: open.number,
      startedAt: open.started_at,
      deadlineAt: open.deadline_at,
      // Not null while the music is paused: the voting time that is left, frozen. Clients show it instead of counting down.
      frozenMs: open.paused_remaining_ms,
      songEndsAt: open.song_ends_at,
      voted, // who has voted (not for whom)
      // Only what the Host allowed to show. null = hidden.
      song: {
        title: room.show_title === 1 ? open.title : null,
        artist: room.show_artist === 1 ? open.artist : null,
        albumArt: room.show_cover === 1 ? open.album_art : null,
      },
    }
  } else if (last) {
    const votes = db.prepare('SELECT voter_id AS voterId, voted_for_id AS votedForId FROM votes WHERE round_id = ?').all(last.id)
    const points = Object.fromEntries(
      db.prepare('SELECT player_id, points FROM round_points WHERE round_id = ?').all(last.id).map((r) => [r.player_id, r.points]),
    )
    game.reveal = {
      number: last.number,
      authorId: last.author_id,
      song: { trackId: last.track_id, title: last.title, artist: last.artist, albumArt: last.album_art },
      votes,
      points,
      outcome: last.outcome,
    }
  }
  return game
}

/** Things only this one player may know. */
function buildYou(db, room, viewerId) {
  if (!viewerId) return null
  const open = db.prepare(ROUND_WITH_SONG).get(room.id, 0)
  if (!open) return { isAuthor: false, vote: null }
  const vote = db.prepare('SELECT voted_for_id AS id FROM votes WHERE round_id = ? AND voter_id = ?').get(open.id, viewerId)
  return { isAuthor: open.author_id === viewerId, vote: vote?.id ?? null }
}
