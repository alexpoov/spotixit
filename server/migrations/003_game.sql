-- 003_game.sql: what the game phase needs.
--
-- ALTER TABLE ... ADD COLUMN is how SQLite changes an existing table. The new
-- columns of old rows are simply NULL (or the default).

-- rooms: which Spotify device plays, when the music was started, and whether
-- the last check found it paused.
ALTER TABLE rooms ADD COLUMN device_id TEXT;
ALTER TABLE rooms ADD COLUMN playback_started_at INTEGER;
ALTER TABLE rooms ADD COLUMN playback_paused INTEGER NOT NULL DEFAULT 0;

-- rounds: number in the play order (1, 2, 3...), when the song really ends,
-- when voting was closed and what the outcome was ('mixed' / 'all' / 'none').
ALTER TABLE rounds ADD COLUMN number INTEGER;
ALTER TABLE rounds ADD COLUMN song_ends_at INTEGER;
ALTER TABLE rounds ADD COLUMN closed_at INTEGER;
ALTER TABLE rounds ADD COLUMN outcome TEXT;

-- The points every player got in every closed round. Stored once at closing, so
-- the standing and the awards are simple sums and never recalculated.
CREATE TABLE round_points (
  round_id   INTEGER NOT NULL REFERENCES rounds(id)  ON DELETE CASCADE,
  player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  points     INTEGER NOT NULL,
  PRIMARY KEY (round_id, player_id)
);
