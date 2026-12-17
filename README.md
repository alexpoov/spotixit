# Spotixit

Catchy line to make your panties wet.

## Description 

<!-- https://code.visualstudio.com/docs/languages/markdown - markdown vscode -->
<!-- SHift⌘V for preview -->
A fun party guess-song game, something between Dixit and Kahoot. Create a playlist with own songs and guess who added them. The goal to be recognizable, but not obvious: guessed by at least 1 person, but not by everyone.

## More detailed description

1. Minimum 3 players are required: 1 **Host** that logs in with their spotify premium account, and 2+ **Guests**.
2. the Host selects the name and the cover of the future playlist, the amount of songs, and what to show during the game (song title, artist, album cover) and gets a 4 letter code / QR to share with friends.
3. when everyone is in, players start adding songs via search tab. When you're satisfied you lock your choice. 
4. once everyone is locked, the server shuffles the songs, creates the playlist on the Host's account and starts it on the Host's spotify client.
5. play phase: listen to songs, vote for players until the voting timer ends, mock the losers, play next song etc. until the playlist is ended
6. in the end: final standing, awards and the link to the playlist, so everyone can save it as a memory.  

### Points

I've adapted a Dixit scoring model

- somebody guessed, but not everyone: the author and everyone who guessed right get **3**, others get 0.  
- everyone guessed right or nobody did: the author gets 0, all others get **2** (it's a default and might become a setting).  

## System
<!-- ### Design

> *(Design System is in the project's [Figma](https://www.figma.com/design/iToC0Lvy0uo0Q3B53Cq9Pf/spotify_dixit_game?node-id=0-1&t=csbXr3X1ir2KVOfz-1))* -->

### Architecture

```mermaid
C4Container
    title spotixit - containers

    Person(host, "Host", "Has spotify premium, logs in, creates the room, phone is connected to speakers")
    Person(guest, "Guest", "Joins with a code / QR and a nickname, no spotify login")

    System_Boundary(sx, "spotixit (own server)") {
        Container(nginx, "nginx", "reverse proxy", "HTTPS, serves the frontend, proxies /api and the event stream")
        Container(spa, "Frontend", "Vue 3, Vite", "Mobile-first SPA: lobby, song picking, voting, standing")
        Container(api, "Backend", "Node.js, Express", "Rooms, players, game logic, scoring, spotify proxy, SSE")
        ContainerDb(db, "Database", "SQLite", "Rooms, players, songs, votes, host tokens, 24h of session data")
    }

    System_Ext(accounts, "Spotify Accounts", "OAuth 2.0 login of the Host")
    System_Ext(webapi, "Spotify Web API", "Search, playlist + cover, playback control")
    System_Ext(client, "Spotify client", "Host's phone, plays the playlist on the speakers")

    Rel(host, nginx, "Uses", "HTTPS")
    Rel(guest, nginx, "Uses", "HTTPS")
    Rel(nginx, spa, "Serves")
    Rel(nginx, api, "Proxies /api")
    Rel(spa, api, "Actions (POST) + live updates (SSE)")
    Rel(api, db, "Reads / writes", "SQL")
    Rel(api, accounts, "Exchanges / refreshes tokens", "HTTPS")
    Rel(api, webapi, "Search, create playlist, start playback, poll now playing", "HTTPS")
    Rel(webapi, client, "Spotify Connect")
```

### Sequence

```mermaid
sequenceDiagram
    autonumber
    actor H as Host
    actor G as Guest
    participant W as Web app (Vue)
    participant S as Backend (Node)
    participant SP as Spotify

    rect rgb(240, 240, 240)
    Note over H,SP: Setup
    H->>W: open the page, log in
    W->>S: start login
    S->>SP: OAuth redirect and code exchange
    SP-->>S: tokens (kept only on the server)
    H->>W: create room (N songs, what to show, title, cover)
    S-->>H: 4 letter code + QR
    G->>W: open link or type the code
    G->>W: nickname + gif avatar
    S-->>H: lobby updates (SSE)
    S-->>G: lobby updates (SSE)
    H->>W: start
    end

    rect rgb(240, 240, 240)
    Note over H,SP: Song picking
    loop until everyone is locked
        G->>S: search "title / artist"
        S->>SP: search (host token)
        SP-->>S: results
        S-->>G: results
        G->>S: add / remove a song (stored in db)
        G->>S: lock my choice
    end
    S->>S: shuffle all songs
    S->>SP: create playlist, add songs, upload cover
    H->>SP: pick the speaker in the spotify client
    S->>SP: start playing the playlist (shuffle off)
    end

    rect rgb(240, 240, 240)
    Note over H,SP: Game
    loop every song
        S->>SP: poll now playing (about every 5 sec)
        SP-->>S: current song + progress
        S-->>G: new round, voting deadline = length - 10 sec
        G->>S: vote for a player (changeable until the deadline)
        S->>S: calculate points
        S-->>G: reveal + updated standing
    end
    S-->>H: final standing, awards, playlist link
    S-->>G: final standing, awards, playlist link
    end
```

### Limits

Spotify's development mode limits the app **at most 5 different people that can host games**, and they should be added to the developer dashboard (*bruh*). If you want to be added, write to alexpoov 99 at gmail dot com.

### MVP 

- Host login via Spotify API (premium only), guests join with a code / QR and a nickname.
- Room creation and sharing, sessions that survive a refresh.
- Song picking with search, own storage of songs and a lock button.
- Playlist creation (title dice, cover templates) and the playback of the whole playlist on the Host's spotify client.
- A basic voting system with a timer and points.
- Mobile-first only, no host screen yet.
### Run locally

```bash
npm run install:all          # installs root, server/ and web/ dependencies
cp server/.env.example server/.env   # then fill in the real values (never commit .env)
npm run dev                  # backend on :3000, frontend on :5173 (proxies /api to the backend)
```

Open http://localhost:5173 - the head page should say "backend is alive".
