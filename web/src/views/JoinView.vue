<!--
  JoinView.vue - join a game with the 4 letter code (or by opening the QR link,
  which arrives here as /join?code=ABCD with the code already filled in).
-->
<script setup>
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '../stores/session.js'
import AvatarPicker from '../components/AvatarPicker.vue'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const code = ref(String(route.query.code ?? '').toUpperCase().slice(0, 4))
const nickname = ref('')
const avatar = ref('')
const error = ref('')
const busy = ref(false)

async function submit() {
  error.value = ''
  busy.value = true
  try {
    await session.joinRoom({ code: code.value, nickname: nickname.value, avatar: avatar.value })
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
    <h1>Join a game</h1>
    <form @submit.prevent="submit">
      <label>
        Game code
        <input
          v-model="code"
          class="code-input"
          maxlength="4"
          autocapitalize="characters"
          autocomplete="off"
          required
          @input="code = code.toUpperCase()"
        />
      </label>
      <label>
        Your nickname
        <input v-model="nickname" maxlength="24" required />
      </label>
      <AvatarPicker v-model="avatar" />

      <p v-if="error" class="error">{{ error }}</p>
      <button class="primary" :disabled="busy">Join</button>
    </form>
    <router-link to="/">Back</router-link>
  </main>
</template>
