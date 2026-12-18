# CLAUDE.md

Guidance for Claude Code in this repo. Product description and diagrams: [README.md](README.md).

## Project in one paragraph

spotixit is a mobile-first web game (Dixit x Guess Song). The Host (Spotify Premium) logs in; guests join with a 4 letter code / QR and a nickname. Everyone picks N songs (stored in our own DB), the server shuffles them once, creates the playlist on the Host's account, starts it on the Host's Spotify client, and the players vote on who added each song. Points, awards, final standing, link to the playlist.

## Stack and decisions

- **Backend:** Node.js (**22 or newer**, `better-sqlite3` needs it) + Express 5, plain JavaScript (ES modules). Not TypeScript (the project is educational, keep the tooling light). Tests: Node's built-in `node --test` (`npm test --prefix server`).
- **DB:** SQLite via `better-sqlite3` (synchronous, simple, plain SQL, no ORM). SQL migrations are numbered `.sql` files.
- **Frontend:** Vue 3 (Composition API, `<script setup>`) + Vite + Pinia + vue-router. Mobile-first.
- **Realtime:** Server-Sent Events (server -> browser) + normal `POST` requests (browser -> server). No websockets in the MVP.
- **Identity:** random player token in `localStorage`, sent in a header. The server is the single source of truth. Sessions live 24h since the last activity.
- **Spotify:** Authorization Code flow, only the Host logs in. Tokens are stored encrypted on the server, never sent to the browser. All Spotify calls go through one small wrapper that refreshes the token and respects `429 Retry-After`.
- **Hosting:** the user's own server (Debian), nginx as reverse proxy, the site lives at `https://alexpoov.com/spotixit/`. nginx serves the built Vue app from `/var/www/html/spotixit` and proxies `/spotixit/api/` to Node on `127.0.0.1:3000` (prefix stripped). Node runs under systemd. Details: "Deployment (live)" below.
- **Playback (MVP):** start the whole playlist once (shuffle off, the order is already shuffled in our DB). The server polls the Host's "now playing" every ~5 sec **per game** (not per player) to detect song changes. A "next" button for the Host is the fallback when sync breaks. Per-song playback control or a smarter sync is post-MVP.
- **Scoring** (borrowed from the Dixit board game, revised rules): somebody guessed, but not everyone -> author + correct guessers get 3, others 0. Everyone or nobody guessed -> author 0, players who voted get 2. Implemented as a pure function with unit tests. A player who did not vote counts as a wrong guess and gets 0 points. Dixit's decoy bonus (+1 per vote on your card) is NOT implemented ("TBA" on the home page).
- **Standing order:** points, then "guessed" (number of songs the player guessed right; shown in grey as `(N guessed)`), then who joined first. The server sorts, the client only displays; players share a rank only when points AND guessed are equal.
- **Rounds:** votes are changeable until the deadline (song end minus 10 s, at least 8 s). A round closes ONLY at the deadline or when the next song starts, never early. The state never reveals the author of the current song before the reveal (only the author's own `you.isAuthor`).
- **Last song:** the Host sees "Finish the game" instead of "Next song" / "End game"; the server refuses `skip` on the last song, and finishing pauses the music.
- **Awards:** best guesser (most correct guesses), sneakiest (fewest `caught`, at least 1, tie-break more `fooled`), twins (BOTH directions: A's songs were taken for B AND B's songs for A; ranked by the weaker direction, then the total), at least you tried (fewest correct guesses). An award is skipped when everybody would get it.
- **Playlist cover:** one of three kinds: a template from `assets/covers/`, an "Auto" gradient (5 styles, picked by `rooms.cover_seed` that the browser rolls on each tap of Auto), or the Host's own photo. The photo is shrunk and rotated in the browser (canvas, `web/src/lib/photo.js`), sent as a raw `image/jpeg` body (6 MB cap), cropped to a square by `sharp` (`attention`), dimmed, vignetted, and the title + date are drawn with a shadow. Only the FINISHED cover is stored (`room_covers`); the original is never kept, and it goes with the room after 24h of inactivity (the form says "about 24 hours after the game"). Rendered on the fly (needs a font, `fonts-dejavu-core` on Linux), stored in the DB (`room_covers`) and shown in the app; the upload to Spotify is best effort (flaky), a failure is logged and not fatal. Needs the `ugc-image-upload` scope.
- **Cleanup:** at startup and every 30 min the server deletes rooms idle for 24h (cascade), expired Host sessions and unused Spotify tokens.

## Rules for the code (this is a learning project)

- **Comment a lot.** The user knows Python/Flask, but not Node/Vue. Every file starts with a short "what is this file for" comment. Explain the *why* and any JS/Vue concept that has no obvious Flask analogue (async/await, middleware, reactivity, `ref` vs `computed`, SSE...). Where useful, compare with Flask in a comment.
- Prefer boring, readable code over clever code. Small files, small functions.
- Never commit secrets (see "Git and secrets" below). `.env` is git-ignored, `.env.example` is committed.
- Don't add dependencies without a one-line reason in the commit / reply.
- **Local dev must be opened at `http://127.0.0.1:5173`, not `localhost`** (Spotify redirects to 127.0.0.1 and the login cookies must match). Vite is configured to listen on 127.0.0.1.
- **Express 5 gotcha:** `req.host` is read-only, so the Host's account is on `req.hostAccount`. Tests that use fake `req` objects hide this kind of bug; prefer testing through the real app (`createApp`).
- **Sub-path:** production lives under `/spotixit/`. The Vite `base` is `/spotixit/` for `build` and `/` for `serve` (`web/vite.config.js`); client URLs go through `import.meta.env.BASE_URL` / `apiUrl()`; the backend uses `PUBLIC_BASE_PATH` for cookie paths. Never hard-code absolute `/api` or `/assets` in the client. Files inside `public/` that Vite does not rewrite (e.g. `site.webmanifest`) need relative paths.
- UI strings in English. Nicknames are any UTF-8 string (trim + max length, no heavy sanitizing). Escape on render (Vue does it by default, never use `v-html` on user data).

## Git and secrets

**The remote (`origin`, github.com/alexpoov/spotixit) is a PUBLIC repo.** Anything committed here is visible to everyone, and deleting it later does not remove it from the history. Be paranoid.

- **Commit every meaningful change, but NEVER push.** The user pushes themselves after the review. This overrides the default "commit only when asked" rule. Never run `git push`, never force anything, never touch the remote. **A push to `main` deploys to production automatically** (GitHub Action, see "Deployment (live)"), so the user stays the gatekeeper.
- **Identity:** commits are authored as `alexpoov` with the GitHub noreply address (`<id>+alexpoov@users.noreply.github.com`). Never use the user's work email anywhere in git. **Never rewrite history** (rebase, amend of pushed commits, filter-branch, force-push) unless the user explicitly asks for it in that message.
- **Meaningful commits:** one logical change per commit (e.g. "add room code generator", not "stuff"), a short imperative subject line, a body explaining the *why* when it is not obvious. Commit at the end of each step of the plan at the latest, and keep the tree buildable. Do not mix unrelated changes (formatting, deps, features) in one commit.
- **Before every commit:** run `git status` and `git diff --staged`, stage files by name (no `git add -A` / `git add .`), and read what is going in. Stop and tell the user if anything looks like a secret.
- **Secrets that must never be committed:** Spotify client secret, access / refresh tokens, the token encryption key, session secrets, `.env*` files (except `.env.example` with fake placeholder values), the SQLite database files (`*.db`, `*.sqlite*`, `-wal`, `-shm`), private keys and certificates (`*.pem`, `*.key`), server credentials, real emails / personal data of players or hosts, logs.
- **`.gitignore` first:** before creating any file that could hold secrets or generated data (`.env`, the DB, `node_modules/`, `dist/`, logs, uploads), make sure it is already ignored. Add the ignore rule in the same or an earlier commit, and check with `git check-ignore -v <file>`.
- `.env.example` has only variable names and obviously fake values. Never paste real keys into chat, code, comments, docs, tests or commit messages. Tests use fake tokens.
- **`deploy/` is git-ignored** (server-specific files: nginx snippet, systemd unit, `release.sh`, sudoers example, README). Claude may draft and edit files there, but they are never committed, so they must still use placeholders for anything private (no IPs, keys, passwords); the user copies them to the server by hand. The deploy workflow itself lives in `.github/workflows/deploy.yml` and IS committed. Its secrets (`DEPLOY_KEY`, `DEPLOY_HOST`, `DEPLOY_USER`) live only in GitHub's repo settings; never ask for or print them.
- If a secret is committed by mistake, tell the user immediately. They must **rotate it** (e.g. regenerate the Spotify client secret in the dashboard) - rewriting history is not enough on a public repo.

## Layout

```
spotixit/
  server/        Express app: src/{app,index,config,cleanup}.js, routes/, game/ (engine, scoring, awards, hub, roomState, cover...),
                 spotify/ (auth, api, trackIndex), auth/, middleware/; migrations/001-005 (numbered .sql files)
  web/           Vue app: src/{views,components,stores,lib}; public/icons (favicons, manifest)
  assets/
    covers/      playlist cover templates (made by the user; the folder is the user's to commit)
    avatars/     small meme gifs (picked by the user; an emoji fallback is used while it is empty)
    playlist-names.txt   funny names for the dice button (the user rewrites them)
  deploy/        GIT-IGNORED: nginx snippet, systemd unit, release.sh, sudoers example, README
  .github/workflows/deploy.yml   tests, then SSH to the server -> release.sh
  stuff/         the user's notes and images (README diagrams)
```

don't delete already existing files. 

## Data model (draft; the real schema is `server/migrations/001_init.sql`, timestamps are epoch ms)

`rooms`(id, code, host_spotify_id, status[lobby|picking|playing|finished], songs_per_player, show_title, show_artist, show_cover, playlist_name, cover_file, playlist_id, playlist_url, created_at, last_activity)
`players`(id, room_id, token_hash, nickname, avatar, is_host, locked, joined_at)
`songs`(id, room_id, player_id, spotify_track_id, uri, title, artist, album_art, duration_ms, position)  -- position = shuffled play order, set at lock time
`rounds`(id, room_id, song_id, started_at, deadline_at, closed)
`votes`(round_id, voter_id, voted_for_id)  -- changeable until the deadline
`spotify_accounts`(host_spotify_id, access_token_enc, refresh_token_enc, expires_at)
`host_sessions`(hash of the `spotixit_host` cookie -> host account, expiry)  -- migration 002
`room_covers`(room_id PK, jpeg BLOB)  -- migration 004, separate so the hot `rooms` row stays small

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
2.3 **[AGENT]** (done, tried against the real API: search, playlist, cover, playback work) Spotify wrapper: `search`, `createPlaylist`, `addItems`, `uploadCover`, `getDevices`, `startPlayback`, `getNowPlaying`, with `429` handling and a small search cache.
2.4 **[AGENT]** (done) Head page copy: "Host needs Spotify Premium".
**Checkpoint:** the user logs in locally and sees their Spotify display name.

### Phase 3 - Rooms, lobby, reconnect

3.1 **[AGENT]** (done; the routes have no room code in the URL, the token already says which room, so it is `/api/rooms/events` and not `/api/rooms/:code/events`) Endpoints: create room (settings), join by code, get room state, leave. SSE endpoint `/api/rooms/:code/events` pushing a full state snapshot on connect and after every change.
3.2 **[AGENT]** (done) Vue: host "new game" form (N songs, show title/artist/cover toggles), join screen (code input + QR scan via link), lobby with players, QR code display.
3.3 **[AGENT]** (done; the stream is read with fetch because EventSource cannot send an Authorization header) Reconnect: token in `localStorage`; on load the app asks the server "who am I and in which room" and drops the user back into the right screen; SSE auto-reconnect.
3.4 **[USER]** (not done yet) Pick ~20-30 small meme gifs into `assets/avatars/` (small file size, e.g. under 150 KB each).
3.5 **[AGENT]** (done, with built-in emoji until the gifs are added) Avatar picker from that folder.
**Checkpoint:** 3 browser tabs join one room, refresh mid-lobby, and nobody is kicked out.

### Phase 4 - Song picking

4.1 **[AGENT]** (done; the route is `/api/songs/search`) `/api/search?q=` proxy (debounce on the client, limit results, hide unplayable tracks).
4.2 **[AGENT]** (done) Vue: search results table with "add", progress bar `k / N`, a smaller "my picks" table with delete, lock / unlock button. Duplicate policy: the same track cannot be added twice in a room (show "already in the game", reveals nobody).
4.3 **[AGENT]** (done; the host sees who is locked, not who picked what) Server rules: max N songs per player, locked players cannot edit, host sees only "x of y locked", never who picked what.
4.4 **[AGENT, optional]** (not done yet) Preview play button using Spotify's embed iframe (the `preview_url` field is not reliable for new apps).
**Checkpoint:** a full picking round with 3 players, everyone locks, host gets "all locked".

### Phase 5 - Playlist creation

5.1 **[USER]** (in progress: 3 draft names in `assets/playlist-names.txt` to be rewritten, 1 test cover `assets/covers/sample.jpg`, still untracked) Make 3-6 cover templates (square JPEG, resized to under 256 KB) into `assets/covers/`. Write ~30 funny playlist names (or ask Claude to draft them and edit).
5.2 **[AGENT]** (done, except uploading an own picture, which moved to the backlog) Dice button (random funny name), cover picker, optional upload (resize + compress to < 256 KB with `sharp`), templates get the title and the date drawn on the fly.
5.3 **[AGENT]** (done, safe to retry after a failure) On "all locked": shuffle once, save `position`, create the playlist, add songs in that order, upload the cover, store `playlist_id` / `playlist_url`.
**Checkpoint:** the playlist shows up in the user's Spotify with the right songs and cover. (The cover upload is known to be flaky, so test it early and fall back to no cover with a warning.)

### Phase 6 - Game

6.1 **[AGENT]** (done; a one-tap start with the active device was discussed and postponed) "Pick your device" step for the Host (list devices, transfer playback, retry on `NO_ACTIVE_DEVICE`, hint to open Spotify on the phone first).
6.2 **[AGENT]** (done) Start the playlist (shuffle off, repeat off). Poller: one per active room, ~5 sec, detects a changed track id, creates the next round with `deadline = start + duration - 10 sec`, stops when the room finishes. Host "next song" fallback button.
6.3 **[AGENT]** (done) Voting screen: buttons per player (not yourself, avatar + nickname), timer from the server deadline, change vote until the deadline, hidden title / artist / cover according to the room settings.
6.4 **[AGENT]** (done) Round close: calculate points, push the reveal and the standing, short standing animation, a small side panel to open the standing any time.
**Checkpoint (real test with friends, a real speaker) - NOT done yet, the user has only tested alone:** play 5-6 songs and write down how off the sync is, what breaks on pause / skip, what the phone screen leaks.

### Phase 7 - Finish

7.1 **[AGENT]** (done) Final standing + awards (definitions in "Stack and decisions").
7.2 **[AGENT]** (done) End screen with the playlist link and a copy button.
7.3 **[AGENT]** (done) Cleanup job: delete rooms and tokens older than 24h of inactivity.

### Phase 8 - Deployment

8.1 **[USER]** (done) Server prepared: Node 22+, fonts, domain, certbot (HTTPS already existed for alexpoov.com).
8.2 **[BOTH]** (done, git-ignored in `deploy/`) `nginx-spotixit.conf` (only `location` blocks, included inside the existing 443 server block; a second server block for the same name would conflict), `spotixit.service`, `release.sh`, `sudoers-spotixit`, `README.md`.
8.3 **[USER]** (done) Production `server/.env` (`NODE_ENV=production`, `PUBLIC_BASE_PATH=/spotixit`, production redirect URI, a NEW `TOKEN_ENCRYPTION_KEY`) and the redirect URI in the Spotify dashboard.
8.4 **[BOTH]** (in progress) Smoke test on the real domain from a phone on mobile data: the site is up; a full game on phones is still to be played.
8.5 **[BOTH]** (done) CI/CD: `.github/workflows/deploy.yml` runs the server tests and builds the web app, then SSHes to the server. The deploy key in `authorized_keys` is locked with `command="cd ~/spotixit && bash deploy/release.sh",restrict`, so the SSH step runs only the release script (`git pull`, `npm ci`, build, rsync `web/dist` to `/var/www/html/spotixit`, `systemctl restart spotixit`). The sudoers file allows exactly those three `sudo` commands without a password.

## Deployment (live) - how it works and what bit us

- **Release = push to `main`.** The Action runs; a green run means the script ran on the server (check the SSH step log for `done. check: ...`).
- **nginx serves only `/var/www/html/spotixit`** (the built files), never the home folder (`www-data` cannot read it, and `.env` / the DB live there). `dist/` is git-ignored: it is build output, regenerated on every release.
- **Past failures, in case they come back:** a missing `base` in Vite gives a blank page (assets requested from `/assets/`); a `try_files` fallback to a missing `index.html` gives a 500 (redirection cycle); a Node older than 22 makes the service die with SEGV (rebuild `node_modules` after upgrading Node); an `authorized_keys` line without `command=` makes the SSH step "succeed" without deploying; the `include` of the nginx snippet must sit directly in the `server {}` block, not inside another `location`.
- **Production `.env` is never in the repo.** `server/.env.example` has only placeholders.

### Post-MVP backlog

- Host screen (big-screen view with the timer and the reveal).
- Smarter playback sync / per-song control, drift compensation.
- Reordering the final playlist, "save for everyone" helpers.
- Own gif picker (Tenor / Giphy) instead of a fixed folder.
- Configurable points (e.g. 1 instead of 2 for all / nobody).
- Postgres instead of SQLite if it ever needs it.
- Dixit's decoy bonus (+1 per wrong vote a player's songs attract, with a cap) - the home page says "TBA".
- One-tap start with the active Spotify device (the device step feels excessive).
- Preview play button (4.4).
- Known limits: a player who leaves mid-game removes their songs from our records but not from the Spotify playlist; a song skipped before detection never gets a round; shuffle stays off in the Host's account after a game; the phone's now-playing screen spoils hidden titles.

## Current state (2026-12)

All phases 0-7 are done; the app is deployed and updates on every push to `main`. The server has 100 passing tests (`npm test --prefix server`), the frontend builds with `npm run build --prefix web`. Not yet done: a real game with friends on phones (the Phase 6 checkpoint), the avatar gifs (3.4), cover templates and playlist names (5.1), `assets/covers/` still untracked.

## Open questions

Confirmed by the user: SQLite, SSE, Express, plain JS; the Host plays too (has songs and votes); poll-based song detection with the Host's "next song" fallback is good enough for the MVP.

1. After the first real game night: how far off is the sync, what breaks on pause / skip, does the phone screen leak titles?
2. Add the Dixit decoy bonus, and with what cap?
