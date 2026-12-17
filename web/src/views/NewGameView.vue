<!--
  NewGameView.vue - the Host creates a game: how many songs each player adds,
  what is shown during the game, and the Host's own nickname and avatar.
-->
<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api.js'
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

onMounted(async () => {
  try {
    // Must be logged in with Spotify; prefill the nickname with the Spotify name.
    nickname.value = (await api('GET', '/auth/me')).displayName
  } catch {
    router.replace('/')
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
