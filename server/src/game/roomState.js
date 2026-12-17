// server/src/game/roomState.js
// Builds the "snapshot" of a room that is sent to every browser.
//
// The browsers never assemble state from many small updates: after ANY change
// the server sends the complete current state. That is simple, and it is also
// why a reconnecting phone can never be out of sync - the first message it
// receives after reconnecting is the full truth.
//
// This is public state: it must never contain who picked which song,
// tokens, or anything else that would spoil the game.

export function buildRoomState(db, config, roomId, isOnline = () => false) {
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId)
  if (!room) return null

  const players = db.prepare(
    'SELECT id, nickname, avatar, is_host, locked FROM players WHERE room_id = ? ORDER BY id',
  ).all(roomId)

  return {
    code: room.code,
    status: room.status,
    minPlayers: config.minPlayers,
    playlistUrl: room.playlist_url, // set once the playlist exists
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
}
