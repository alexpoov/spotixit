<!--
  HomeView.vue - the head page: log in as a Host, or join a game as a guest.
-->
<script setup>
import { ref, onMounted } from 'vue'
import { api, apiUrl } from '../lib/api.js'
import { useSessionStore } from '../stores/session.js'

const session = useSessionStore()

// `ref` makes a reactive variable: when `x.value` changes, the template below
// re-renders by itself (no manual DOM updates, unlike plain JS).
const hostName = ref(null) // display name of the logged-in Host, or null
const loginStatus = ref(new URLSearchParams(location.search).get('login')) // ok / denied / not_premium / error

const messages = {
  denied: 'Login was cancelled.',
  not_premium: 'The Host needs Spotify Premium.',
  error: 'Login failed, please try again.',
}

// onMounted runs once, right after the component appears on the page.
onMounted(async () => {
  try {
    hostName.value = (await api('GET', '/auth/me')).displayName // the browser sends the session cookie by itself
  } catch {
    // 401 = not logged in, that's fine
  }
})

async function logout() {
  await api('POST', '/auth/logout')
  hostName.value = null
}
</script>

<template>
  <main>
    <h1>spotixit</h1>
    <p class="muted">Add songs, guess who added them. Like Dixit, with music.</p>

    <details class="howto">
      <summary>How to play</summary>
      <ol>
        <li>You need 3 or more players. The host (with Spotify Premium) creates a game, everybody else joins with the 4-letter code or QR.</li>
        <li>Everyone adds the same number of songs and locks their choice.</li>
        <li>The playlist plays in random order. After each song, tap who you think added it. You can change your mind until the countdown ends.</li>
        <li>Be recognisable, but not obvious! If some guess right, the author and the right guessers get 3 points. If everybody or nobody does, the author gets 0 and the rest get 2.</li>
        <li>Most points wins (more correct guesses breaks a tie). Awards and the playlist come at the end.</li>
      </ol>
    </details>

    <p v-if="session.notice" class="banner">{{ session.notice }}</p>
    <p v-if="messages[loginStatus]" class="error">{{ messages[loginStatus] }}</p>

    <section>
      <h2>Join a game</h2>
      <router-link class="button primary" to="/join">Enter a code</router-link>
    </section>

    <section>
      <h2>Host a game</h2>
      <p class="muted">Hosting needs a Spotify Premium account.</p>
      <div v-if="hostName">
        <p>Logged in as <strong>{{ hostName }}</strong></p>
        <router-link class="button primary" to="/new">Create a game</router-link>
        <button class="link" @click="logout">Log out</button>
      </div>
      <!-- A normal link, not fetch(): the browser has to leave for Spotify's page. -->
      <a v-else class="button" :href="apiUrl('/auth/login')">Log in with Spotify</a>
    </section>
  </main>
</template>
