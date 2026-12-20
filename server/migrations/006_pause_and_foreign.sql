-- 006_pause_and_foreign.sql: pause-aware voting timer, and "a wrong song is playing".
--
-- rounds.paused_remaining_ms: NULL while the round's timer runs. While the music is
-- paused it holds the voting time that is left, frozen (so nothing closes the round).
-- On resume the deadline is recalculated from the music's position and this goes back to NULL.
ALTER TABLE rounds ADD COLUMN paused_remaining_ms INTEGER;

-- rooms.playback_foreign: 1 while Spotify plays a track that is not a song of this
-- game's playlist (purely informative, shown as a banner).
ALTER TABLE rooms ADD COLUMN playback_foreign INTEGER NOT NULL DEFAULT 0;
