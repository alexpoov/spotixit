<!--
  PickPanel.vue - the song picking screen.
    1. a search box + results with an "Add" button
    2. a progress bar k / N
    3. a smaller list "my picks" where a song can be removed
    4. a Lock button when you are satisfied
  Everything here is private to the player: nobody sees another player's picks.
-->
<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { api } from '../lib/api.js'
import { useSessionStore } from '../stores/session.js'
import SongRow from './SongRow.vue'
import PlayerList from './PlayerList.vue'

const session = useSessionStore()

const query = ref('')
const results = ref([])       // search results, each with a status: free / mine / taken
const searching = ref(false)
const picks = ref([])         // my chosen songs
const limit = ref(0)          // N songs per player
const error = ref('')
const creating = ref(false)  // the Host pressed "Create playlist" and Spotify is working

// Whether I am locked comes from the live room state, so it is the same on all my tabs.
const players = computed(() => session.room.players)
const locked = computed(() => players.value.find((p) => p.id === session.me.id)?.locked ?? false)
const lockedCount = computed(() => players.value.filter((p) => p.locked).length)
const allLocked = computed(() => lockedCount.value === players.value.length)
const progress = computed(() => (limit.value ? (picks.value.length / limit.value) * 100 : 0))
const full = computed(() => picks.value.length >= limit.value)

// Run a server action and show its error message, if any, instead of crashing.
async function attempt(action) {
  error.value = ''
  try {
    return await action()
  } catch (err) {
    error.value = err.message
  }
}

function applyMine(data) {
  picks.value = data.songs
  limit.value = data.limit
}

onMounted(async () => {
  await attempt(async () => applyMine(await api('GET', '/songs/mine'))) // restores my picks after a refresh
})

// ---- search with a "debounce": wait until the user stops typing for a moment ----
// Spotify's API quota is shared by everybody, so we do not search on every keystroke.
let timer = null
let latestSearch = 0 // answers can arrive out of order; only the newest one may update the list

watch(query, (text) => {
  clearTimeout(timer)
  if (text.trim().length < 2) {
    results.value = []
    searching.value = false
    return
  }
  searching.value = true
  timer = setTimeout(() => search(text), 400)
})
onBeforeUnmount(() => clearTimeout(timer))

async function search(text) {
  const mine = ++latestSearch
  await attempt(async () => {
    const data = await api('GET', `/songs/search?q=${encodeURIComponent(text.trim())}`)
    if (mine === latestSearch) results.value = data.tracks
  })
  if (mine === latestSearch) searching.value = false
}

// ---- actions ----
async function add(track) {
  await attempt(async () => {
    applyMine(await api('POST', '/songs', { trackId: track.trackId }))
    // Done with this song: empty the search box (the watcher clears the results too),
    // so the next search starts from scratch.
    clearTimeout(timer)
    query.value = ''
    results.value = []
  })
}

async function remove(song) {
  await attempt(async () => {
    applyMine(await api('DELETE', `/songs/${song.id}`))
    const inResults = results.value.find((t) => t.trackId === song.trackId)
    if (inResults) inResults.status = 'free' // it can be added again
  })
}

async function createPlaylist() {
  creating.value = true
  // On success the room status becomes 'playing' via the live stream and this screen is replaced.
  await attempt(() => session.createPlaylist())
  creating.value = false
}

async function removePlayer(player) {
  if (window.confirm(`Remove ${player.nickname} from the game? Their songs will be removed too.`)) {
    await attempt(() => session.removePlayer(player.id))
  }
}

const lock = () => attempt(() => api('POST', '/songs/lock')) // the new state comes through the live stream
const unlock = () => attempt(() => api('POST', '/songs/unlock'))
</script>

<template>
  <section>
    <h1>Pick your songs</h1>

    <div class="progress" :aria-label="`${picks.length} of ${limit} songs`">
      <div class="bar" :style="{ width: progress + '%' }"></div>
    </div>
    <p class="muted">{{ picks.length }} / {{ limit }} songs</p>

    <!-- LOCKED: waiting for the others -->
    <div v-if="locked">
      <p><strong>Your choice is locked.</strong> Waiting for the others ({{ lockedCount }} of {{ players.length }} locked).</p>
      <div v-if="allLocked && session.isHost" class="banner">
        <p>Everybody is locked in. Ready?</p>
        <button class="primary" :disabled="creating" @click="createPlaylist">
          {{ creating ? 'Creating the playlist...' : 'Shuffle and create the playlist' }}
        </button>
      </div>
      <p v-else-if="allLocked" class="muted">Waiting for the host to create the playlist...</p>
      <button v-if="!creating" @click="unlock">Change my picks</button>
    </div>

    <!-- PICKING -->
    <div v-else>
      <input
        v-model="query"
        type="search"
        placeholder="Search by title or artist"
        autocomplete="off"
        :disabled="full"
      />
      <p v-if="full" class="muted">You have all your songs. Remove one to search for another, or lock your choice.</p>

      <p v-if="searching" class="muted">Searching...</p>
      <ul v-if="!full && results.length" class="list">
        <li v-for="track in results" :key="track.trackId">
          <SongRow :song="track">
            <button v-if="track.status === 'free'" class="primary small-btn" @click="add(track)">Add</button>
            <span v-else-if="track.status === 'mine'" class="muted">Added</span>
            <span v-else class="muted">In the game</span>
          </SongRow>
        </li>
      </ul>
      <p v-else-if="!searching && !full && query.trim().length >= 2" class="muted">Nothing found.</p>

      <h2>My picks</h2>
      <p v-if="!picks.length" class="muted">Nothing yet.</p>
      <ul class="list">
        <li v-for="song in picks" :key="song.id">
          <SongRow :song="song" small>
            <button class="small-btn" :aria-label="`Remove ${song.title}`" @click="remove(song)">Remove</button>
          </SongRow>
        </li>
      </ul>

      <button class="primary" :disabled="picks.length !== limit" @click="lock">Lock my choice</button>
    </div>

    <h2>Players</h2>
    <PlayerList
      :players="players"
      :me-id="session.me.id"
      show-locked
      :can-remove="session.isHost"
      @remove="removePlayer"
    />

    <p v-if="error" class="error">{{ error }}</p>
  </section>
</template>

<style scoped>
/* Air between the yellow banner and the "Change my picks" button below it. */
.banner {
  margin-bottom: 1rem;
}
input[type='search'] {
  width: 100%;
  font: inherit;
  padding: 0.7rem;
  border: 1px solid rgba(127, 127, 127, 0.5);
  border-radius: 10px;
  background: transparent;
  color: inherit;
}
.list {
  list-style: none;
  padding: 0;
  margin: 0.5rem 0;
}
.progress {
  height: 8px;
  border-radius: 4px;
  background: rgba(127, 127, 127, 0.25);
  overflow: hidden;
}
.bar {
  height: 100%;
  background: var(--green);
  transition: width 0.2s;
}
.small-btn {
  padding: 0.4rem 0.9rem;
  font-size: 0.85rem;
}
</style>
