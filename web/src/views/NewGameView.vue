<!--
  NewGameView.vue - the Host creates a game: how many songs each player adds,
  what is shown during the game, and the Host's own nickname and avatar.
-->
<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { api, apiUrl } from '../lib/api.js'
import { useSessionStore } from '../stores/session.js'
import AvatarPicker from '../components/AvatarPicker.vue'

const session = useSessionStore()
const router = useRouter()

const nickname = ref('')
const avatar = ref('')
const songsPerPlayer = ref(5)
const showTitle = ref(true)
const showArtist = ref(true)
const showCover = ref(true)
const error = ref('')
const busy = ref(false)

// Playlist: a name (with a "dice" for funny ones) and a cover template.
const playlistName = ref('')
const covers = ref([])      // file names of the templates
const coverFile = ref('')   // '' = no template: a colourful generated cover

async function rollDice() {
  try {
    playlistName.value = (await api('GET', '/playlist/names/random')).name
  } catch {
    // keep what is there
  }
}

// The big preview shows the chosen cover with the typed name drawn on it. The
// server draws it, so we ask only after the Host stopped typing for a moment.
const previewTitle = ref('')
let previewTimer = null
watch(playlistName, (name) => {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(() => { previewTitle.value = name }, 500)
})
onBeforeUnmount(() => clearTimeout(previewTimer))

const previewSrc = () => apiUrl(`/playlist/covers/preview?title=${encodeURIComponent(previewTitle.value)}&file=${encodeURIComponent(coverFile.value)}`)
const thumbSrc = (file) => apiUrl(`/playlist/covers/files/${encodeURIComponent(file)}`)

onMounted(async () => {
  try {
    // Must be logged in with Spotify; prefill the nickname with the Spotify name.
    nickname.value = (await api('GET', '/auth/me')).displayName
  } catch {
    router.replace('/')
    return
  }
  await rollDice() // start with a funny name that can be edited
  previewTitle.value = playlistName.value
  try {
    covers.value = (await api('GET', '/playlist/covers')).covers
    coverFile.value = covers.value[0] ?? ''
  } catch {
    // no templates: the generated cover is used
  }
})

async function submit() {
  error.value = ''
  busy.value = true
  try {
    await session.createRoom({
      nickname: nickname.value,
      avatar: avatar.value,
      songsPerPlayer: songsPerPlayer.value,
      showTitle: showTitle.value,
      showArtist: showArtist.value,
      showCover: showCover.value,
      playlistName: playlistName.value,
      coverFile: coverFile.value,
    })
    router.push('/room')
  } catch (err) {
    error.value = err.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main>
    <h1>New game</h1>
    <form @submit.prevent="submit">
      <label>
        Songs per player
        <input v-model.number="songsPerPlayer" type="number" min="1" max="20" required />
      </label>

      <fieldset>
        <legend>Show during the game</legend>
        <label class="check"><input v-model="showTitle" type="checkbox" /> Song title</label>
        <label class="check"><input v-model="showArtist" type="checkbox" /> Artist</label>
        <label class="check"><input v-model="showCover" type="checkbox" /> Album cover</label>
      </fieldset>

      <fieldset>
        <legend>Playlist</legend>
        <label>
          Name
          <span class="name-row">
            <input v-model="playlistName" maxlength="100" placeholder="Give it a name" />
            <button type="button" class="dice" title="Roll a funny name" @click="rollDice">&#127922;</button>
          </span>
        </label>

        <p class="muted">Cover</p>
        <img class="preview" :src="previewSrc()" alt="Cover preview" />
        <div class="thumbs">
          <button
            type="button"
            class="thumb generated"
            :class="{ selected: coverFile === '' }"
            @click="coverFile = ''"
          >Auto</button>
          <button
            v-for="file in covers"
            :key="file"
            type="button"
            class="thumb"
            :class="{ selected: coverFile === file }"
            @click="coverFile = file"
          >
            <img :src="thumbSrc(file)" alt="" />
          </button>
        </div>
      </fieldset>

      <label>
        Your nickname
        <input v-model="nickname" maxlength="24" required />
      </label>
      <AvatarPicker v-model="avatar" />

      <p v-if="error" class="error">{{ error }}</p>
      <button class="primary" :disabled="busy">Create game</button>
    </form>
    <router-link to="/">Back</router-link>
  </main>
</template>

<style scoped>
.name-row {
  display: flex;
  gap: 0.5rem;
}
.name-row input {
  flex: 1;
  min-width: 0;
}
.dice {
  padding: 0.4rem 0.8rem;
  font-size: 1.3rem;
}
.preview {
  display: block;
  width: 100%;
  max-width: 280px;
  aspect-ratio: 1;
  margin: 0 auto 0.75rem;
  border-radius: 10px;
  background: rgba(127, 127, 127, 0.2);
}
.thumbs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.thumb {
  width: 56px;
  height: 56px;
  padding: 0;
  border-radius: 10px;
  border: 3px solid transparent;
  overflow: hidden;
  font-size: 0.75rem;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.thumb.selected {
  border-color: var(--green);
}
</style>
