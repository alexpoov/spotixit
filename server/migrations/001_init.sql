-- 001_init.sql: the first version of the database schema.
--
-- Conventions:
--   * every timestamp is INTEGER = milliseconds since 1970 (Date.now() in JS).
--     We set them from the app, not with SQL's datetime('now'), so JS and SQL
--     never disagree about time zones or formats.
--   * booleans are INTEGER 0 / 1 (SQLite has no boolean type).
--   * ON DELETE CASCADE: deleting a room removes everything that belongs to it,
--     which is what the 24h cleanup job relies on.

-- One game. `code` is the 4 letters people type to join.
CREATE TABLE rooms (
  id               INTEGER PRIMARY KEY,
  code             TEXT    NOT NULL UNIQUE,
  host_spotify_id  TEXT    NOT NULL,
  status           TEXT    NOT NULL DEFAULT 'lobby'
                   CHECK (status IN ('lobby', 'picking', 'playing', 'finished')),
  songs_per_player INTEGER NOT NULL CHECK (songs_per_player BETWEEN 1 AND 20),
  show_title       INTEGER NOT NULL DEFAULT 1,
  show_artist      INTEGER NOT NULL DEFAULT 1,
  show_cover       INTEGER NOT NULL DEFAULT 1,
  playlist_name    TEXT,
  cover_file       TEXT,
  playlist_id      TEXT,
  playlist_url     TEXT,
  created_at       INTEGER NOT NULL,
  last_activity    INTEGER NOT NULL
);

-- People in a room. The Host is a player too (is_host = 1).
-- We never store the player's token itself, only its SHA-256 hash, so a leaked
-- database cannot be used to impersonate anybody.
CREATE TABLE players (
  id          INTEGER PRIMARY KEY,
  room_id     INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  token_hash  TEXT    NOT NULL UNIQUE,
  nickname    TEXT    NOT NULL COLLATE NOCASE,
  avatar      TEXT,
  is_host     INTEGER NOT NULL DEFAULT 0,
  locked      INTEGER NOT NULL DEFAULT 0,
  joined_at   INTEGER NOT NULL,
  UNIQUE (room_id, nickname)
);

-- Songs picked by players. `position` is the shuffled play order, filled in
-- when everybody has locked (NULL before that).
CREATE TABLE songs (
  id                INTEGER PRIMARY KEY,
  room_id           INTEGER NOT NULL REFERENCES rooms(id)   ON DELETE CASCADE,
  player_id         INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  spotify_track_id  TEXT    NOT NULL,
  uri               TEXT    NOT NULL,
  title             TEXT    NOT NULL,
  artist            TEXT    NOT NULL,
  album_art         TEXT,
  duration_ms       INTEGER NOT NULL,
  position          INTEGER,
  UNIQUE (room_id, spotify_track_id)   -- the same track cannot be added twice in a room
);

-- One round = one song being played and voted on.
CREATE TABLE rounds (
  id           INTEGER PRIMARY KEY,
  room_id      INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  song_id      INTEGER NOT NULL UNIQUE REFERENCES songs(id) ON DELETE CASCADE,
  started_at   INTEGER NOT NULL,
  deadline_at  INTEGER NOT NULL,
  closed       INTEGER NOT NULL DEFAULT 0
);

-- One vote per voter per round; changing a vote = overwriting the row.
CREATE TABLE votes (
  round_id       INTEGER NOT NULL REFERENCES rounds(id)  ON DELETE CASCADE,
  voter_id       INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  voted_for_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  PRIMARY KEY (round_id, voter_id)
);

-- The Host's Spotify tokens, encrypted by the app before they get here.
CREATE TABLE spotify_accounts (
  host_spotify_id    TEXT PRIMARY KEY,
  display_name       TEXT,
  access_token_enc   TEXT NOT NULL,
  refresh_token_enc  TEXT NOT NULL,
  expires_at         INTEGER NOT NULL
);
