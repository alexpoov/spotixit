-- 002_host_sessions.sql: "who is logged in as Host" in a browser.
--
-- The Host logs in with Spotify BEFORE any room exists, so there is no player
-- token yet. After the OAuth callback we give the browser a random session
-- token in an HttpOnly cookie. Like the player tokens, only its hash is stored.
CREATE TABLE host_sessions (
  token_hash       TEXT PRIMARY KEY,
  host_spotify_id  TEXT NOT NULL REFERENCES spotify_accounts(host_spotify_id) ON DELETE CASCADE,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL
);
