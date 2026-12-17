# CLAUDE.md

Guidance for Claude Code in this repo. Product description and diagrams: [README.md](README.md).

## Project in one paragraph

spotixit is a mobile-first web game (Dixit x Guess Song). The Host (Spotify Premium) logs in; guests join with a 4 letter code / QR and a nickname. Everyone picks N songs (stored in our own DB), the server shuffles them once, creates the playlist on the Host's account, starts it on the Host's Spotify client, and the players vote on who added each song. Points, awards, final standing, link to the playlist.

## Stack and decisions

- **Backend:** Node.js + Express, plain JavaScript (ES modules). Not TypeScript (the project is educational, keep the tooling light).
- **DB:** SQLite via `better-sqlite3` (synchronous, simple, plain SQL, no ORM). SQL migrations are numbered `.sql` files.
- **Frontend:** Vue 3 (Composition API, `<script setup>`) + Vite + Pinia + vue-router. Mobile-first.
- **Realtime:** Server-Sent Events (server -> browser) + normal `POST` requests (browser -> server). No websockets in the MVP.
- **Identity:** random player token in `localStorage`, sent in a header. The server is the single source of truth. Sessions live 24h since the last activity.
- **Spotify:** Authorization Code flow, only the Host logs in. Tokens are stored encrypted on the server, never sent to the browser. All Spotify calls go through one small wrapper that refreshes the token and respects `429 Retry-After`.
- **Hosting:** the user's own server, nginx as reverse proxy.
- **Playback (MVP):** start the whole playlist once (shuffle off, the order is already shuffled in our DB). The server polls the Host's "now playing" every ~5 sec **per game** (not per player) to detect song changes. A "next" button for the Host is the fallback when sync breaks. Per-song playback control or a smarter sync is post-MVP.
- **Scoring:** somebody guessed, but not everyone -> author + correct guessers get 3, others 0. Everyone or nobody guessed -> author 0, others 2. Implemented as a pure function with unit tests. A player who did not vote counts as a wrong guess and gets 0 points.

## Rules for the code (this is a learning project)

- **Comment a lot.** The user knows Python/Flask, but not Node/Vue. Every file starts with a short "what is this file for" comment. Explain the *why* and any JS/Vue concept that has no obvious Flask analogue (async/await, middleware, reactivity, `ref` vs `computed`, SSE...). Where useful, compare with Flask in a comment.
- Prefer boring, readable code over clever code. Small files, small functions.
- Never commit secrets (see "Git and secrets" below). `.env` is git-ignored, `.env.example` is committed.
- Don't add dependencies without a one-line reason in the commit / reply.
- UI strings in English. Nicknames are any UTF-8 string (trim + max length, no heavy sanitizing). Escape on render (Vue does it by default, never use `v-html` on user data).

## Git and secrets

**The remote (`origin`, github.com/alexpoov/spotixit) is a PUBLIC repo.** Anything committed here is visible to everyone, and deleting it later does not remove it from the history. Be paranoid.

- **Commit every meaningful change, but NEVER push.** The user pushes themselves after the review. This overrides the default "commit only when asked" rule. Never run `git push`, never force anything, never touch the remote.
- **Meaningful commits:** one logical change per commit (e.g. "add room code generator", not "stuff"), a short imperative subject line, a body explaining the *why* when it is not obvious. Commit at the end of each step of the plan at the latest, and keep the tree buildable. Do not mix unrelated changes (formatting, deps, features) in one commit.
- **Before every commit:** run `git status` and `git diff --staged`, stage files by name (no `git add -A` / `git add .`), and read what is going in. Stop and tell the user if anything looks like a secret.
- **Secrets that must never be committed:** Spotify client secret, access / refresh tokens, the token encryption key, session secrets, `.env*` files (except `.env.example` with fake placeholder values), the SQLite database files (`*.db`, `*.sqlite*`, `-wal`, `-shm`), private keys and certificates (`*.pem`, `*.key`), server credentials, real emails / personal data of players or hosts, logs.
- **`.gitignore` first:** before creating any file that could hold secrets or generated data (`.env`, the DB, `node_modules/`, `dist/`, logs, uploads), make sure it is already ignored. Add the ignore rule in the same or an earlier commit, and check with `git check-ignore -v <file>`.
- `.env.example` has only variable names and obviously fake values. Never paste real keys into chat, code, comments, docs, tests or commit messages. Tests use fake tokens.
- Deploy files in `deploy/` (nginx, systemd) must use placeholders for anything private; the user fills in real values on the server.
- If a secret is committed by mistake, tell the user immediately. They must **rotate it** (e.g. regenerate the Spotify client secret in the dashboard) - rewriting history is not enough on a public repo.

## Planned layout

```
spotixit/
  server/        Express app, db, spotify wrapper, game logic
    migrations/  numbered .sql files
  web/           Vue app
  assets/
    covers/      playlist cover templates (made by the user)
    avatars/     small meme gifs (picked by the user)
  deploy/        nginx conf, systemd unit (drafted by Claude, applied by the user)
```

don't delete already existing files. 

## Data model (draft; the real schema is `server/migrations/001_init.sql`, timestamps are epoch ms)

`rooms`(id, code, host_spotify_id, status[lobby|picking|playing|finished], songs_per_player, show_title, show_artist, show_cover, playlist_name, cover_file, playlist_id, playlist_url, created_at, last_activity)
`players`(id, room_id, token_hash, nickname, avatar, is_host, locked, joined_at)
`songs`(id, room_id, player_id, spotify_track_id, uri, title, artist, album_art, duration_ms, position)  -- position = shuffled play order, set at lock time
`rounds`(id, room_id, song_id, started_at, deadline_at, closed)
`votes`(round_id, voter_id, voted_for_id)  -- changeable until the deadline
`spotify_accounts`(host_spotify_id, access_token_enc, refresh_token_enc, expires_at)

## Step by step plan

Legend: **[AGENT]** Claude does it alone. **[USER]** needs the user (accounts, secrets, server access, creative input). **[BOTH]** Claude prepares, the user applies or decides. Each phase ends with a **Checkpoint** - stop there and let the user test before moving on.

### Phase 0 - Preparation

0.1 **[USER]** Register an app at https://developer.spotify.com/dashboard (the account must have Premium). Add redirect URIs: `http://127.0.0.1:3000/api/auth/callback` (local dev) and `https://alexpoov.com/spotixit/api/auth/callback` (production). Tick "Web API". Put the host account's email under "User management" (up to 5 hosts).
0.2 **[USER]** (done) Provide `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` by putting them into `server/.env` (Claude never needs to see them in chat). Decide the production domain.
0.3 **[USER]** ~~Confirm the open decisions: SQLite, SSE instead of websockets, Express, plain JS.~~ Done, confirmed.
0.4 **[AGENT]** (done) Scaffold `server/` (Express, `dotenv`, `better-sqlite3`) and `web/` (Vite + Vue + Pinia + router), `.gitignore`, `.env.example`, root `README` section "how to run locally".
**Checkpoint:** `npm run dev` starts both; the page opens and calls `GET /api/health`.

### Phase 1 - Backend foundation

1.1 **[AGENT]** (done) DB layer + migration runner + the initial schema from the data model above.
1.2 **[AGENT]** (done) Room code generator (4 letters, no ambiguous ones like O/0, I/1; retry on collision).
1.3 **[AGENT]** (done) Player token auth middleware (reads the header, loads the player, 24h expiry).
1.4 **[AGENT]** (done) Scoring as a pure function + unit tests (Node's built-in `node --test`, no Vitest needed on the server), including edge cases (3 players, a missed vote, self-vote rejected).
**Checkpoint:** tests pass; user reads the scoring tests to confirm the rules.

### Phase 2 - Spotify login (Host)

2.1 **[AGENT]** (done) `/api/auth/login` (redirect with `state`), `/api/auth/callback` (exchange code, store encrypted tokens), token refresh helper.
2.2 **[USER]** (done, login redirects with ?login=ok) Generate the encryption key (`openssl rand -hex 32`) into `.env`, then log in with the real Premium account.
2.3 **[AGENT]** (done, not yet tried against the real API) Spotify wrapper: `search`, `createPlaylist`, `addItems`, `uploadCover`, `getDevices`, `startPlayback`, `getNowPlaying`, with `429` handling and a small search cache.
2.4 **[AGENT]** (login button done, copy still to polish) Head page copy: "Host needs Spotify Premium".
**Checkpoint:** the user logs in locally and sees their Spotify display name.

### Phase 3 - Rooms, lobby, reconnect

3.1 **[AGENT]** (done; the routes have no room code in the URL, the token already says which room, so it is `/api/rooms/events` and not `/api/rooms/:code/events`) Endpoints: create room (settings), join by code, get room state, leave. SSE endpoint `/api/rooms/:code/events` pushing a full state snapshot on connect and after every change.
3.2 **[AGENT]** (done) Vue: host "new game" form (N songs, show title/artist/cover toggles), join screen (code input + QR scan via link), lobby with players, QR code display.
3.3 **[AGENT]** (done; the stream is read with fetch because EventSource cannot send an Authorization header) Reconnect: token in `localStorage`; on load the app asks the server "who am I and in which room" and drops the user back into the right screen; SSE auto-reconnect.
3.4 **[USER]** Pick ~20-30 small meme gifs into `assets/avatars/` (small file size, e.g. under 150 KB each).
3.5 **[AGENT]** (done, with built-in emoji until the gifs are added) Avatar picker from that folder.
**Checkpoint:** 3 browser tabs join one room, refresh mid-lobby, and nobody is kicked out.

### Phase 4 - Song picking

4.1 **[AGENT]** (done; the route is `/api/songs/search`) `/api/search?q=` proxy (debounce on the client, limit results, hide unplayable tracks).
4.2 **[AGENT]** (done) Vue: search results table with "add", progress bar `k / N`, a smaller "my picks" table with delete, lock / unlock button. Duplicate policy: the same track cannot be added twice in a room (show "already in the game", reveals nobody).
4.3 **[AGENT]** (done; the host sees who is locked, not who picked what) Server rules: max N songs per player, locked players cannot edit, host sees only "x of y locked", never who picked what.
4.4 **[AGENT, optional]** (not done yet) Preview play button using Spotify's embed iframe (the `preview_url` field is not reliable for new apps).
**Checkpoint:** a full picking round with 3 players, everyone locks, host gets "all locked".

### Phase 5 - Playlist creation

5.1 **[USER]** (in progress: 3 draft names in `assets/playlist-names.txt` to be rewritten, 1 test cover in `assets/covers/`) Make 3-6 cover templates (square JPEG, resized to under 256 KB) into `assets/covers/`. Write ~30 funny playlist names (or ask Claude to draft them and edit).
5.2 **[AGENT]** (done, except uploading an own picture, which moved to the backlog) Dice button (random funny name), cover picker, optional upload (resize + compress to < 256 KB with `sharp`), templates get the title and the date drawn on the fly.
5.3 **[AGENT]** (done, safe to retry after a failure) On "all locked": shuffle once, save `position`, create the playlist, add songs in that order, upload the cover, store `playlist_id` / `playlist_url`.
**Checkpoint:** the playlist shows up in the user's Spotify with the right songs and cover. (The cover upload is known to be flaky, so test it early and fall back to no cover with a warning.)

### Phase 6 - Game

6.1 **[AGENT]** (done) "Pick your device" step for the Host (list devices, transfer playback, retry on `NO_ACTIVE_DEVICE`, hint to open Spotify on the phone first).
6.2 **[AGENT]** (done) Start the playlist (shuffle off, repeat off). Poller: one per active room, ~5 sec, detects a changed track id, creates the next round with `deadline = start + duration - 10 sec`, stops when the room finishes. Host "next song" fallback button.
6.3 **[AGENT]** (done) Voting screen: buttons per player (not yourself, avatar + nickname), timer from the server deadline, change vote until the deadline, hidden title / artist / cover according to the room settings.
6.4 **[AGENT]** (done) Round close: calculate points, push the reveal and the standing, short standing animation, a small side panel to open the standing any time.
**Checkpoint (real test with friends, a real speaker):** play 5-6 songs and write down how off the sync is, what breaks on pause / skip, what the phone screen leaks.

### Phase 7 - Finish

7.1 **[AGENT]** (done) Final standing + awards: *best guesser* (most correct votes), *sneakiest one* (fewest correct guesses on their own songs while still guessed by someone, tie-break documented in a comment), *twins* (pair whose songs were the most frequently confused by guessers), *at least you tried* (least correct votes).
7.2 **[AGENT]** (done) End screen with the playlist link and a copy button.
7.3 **[AGENT]** (done) Cleanup job: delete rooms and tokens older than 24h of inactivity.

### Phase 8 - Deployment

8.1 **[USER]** Prepare the server: Node LTS, a font for the cover text (`sudo apt install fonts-dejavu-core`), a domain / subdomain pointing to it, Let's Encrypt (certbot).
8.2 **[BOTH]** Claude drafts `deploy/nginx.conf` (HTTPS, static files from `web/dist`, proxy `/api`, SSE needs `proxy_buffering off` and a long `proxy_read_timeout`) and a `systemd` unit or `pm2` config. The user reviews and applies them.
8.3 **[USER]** Put production values in the server's `.env`; add the production redirect URI in the Spotify dashboard (done in 0.1 if the domain was known).
8.4 **[BOTH]** Smoke test on the real domain from a phone on mobile data.

### Post-MVP backlog

- Host screen (big-screen view with the timer and the reveal).
- Smarter playback sync / per-song control, drift compensation.
- Reordering the final playlist, "save for everyone" helpers.
- Upload an own cover picture when creating a game.
- Own gif picker (Tenor / Giphy) instead of a fixed folder.
- Configurable points (e.g. 1 instead of 2 for all / nobody).
- Postgres instead of SQLite if it ever needs it.

## Open questions (to be answered in review)

Confirmed by the user: SQLite, SSE, Express, plain JS (no longer open).

1. Poll-based song change detection + Host "next" fallback OK for the MVP playback?
2. Should the Host also play (have songs and vote)? The plan assumes yes.
