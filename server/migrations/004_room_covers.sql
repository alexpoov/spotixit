-- 004_room_covers.sql: the playlist cover, kept so the app can show it to the players.
--
-- It is a separate table (not a column of `rooms`) because a cover is up to
-- ~180 KB, and the `rooms` row is read very often (every state update).
-- The same picture that is uploaded to Spotify is saved here, so the date drawn
-- on it never changes, even if it is shown the next day.
CREATE TABLE room_covers (
  room_id  INTEGER PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
  jpeg     BLOB NOT NULL
);
