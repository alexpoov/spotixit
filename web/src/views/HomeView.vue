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
const loginStatus = ref(new URLSearchParams(location.search).get('login')) // ok / denied / not_premium / not_registered / error

const messages = {
  denied: 'Login was cancelled.',
  not_premium: 'The Host needs Spotify Premium.',
  not_registered: 'Please write to @alexpoov to get access to host.',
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
    <h1>Spotixit (beta)</h1>
    <p class="muted">Tired of fighting for being party's aux god? Create a shared playlist and play a song guessing game instead!</p>

    <details class="howto">
      <summary>How to play</summary>
      <ol>
        <li>A person with a spotify premium creates the game, everybody else joins with the 4-letter code or QR.</li>
        <li>Everyone adds the same number of songs and locks their choice.</li>
        <li>The playlist plays in random order. During each song, tap who you think added it. You can change your mind until the countdown ends.</li>
        <li>In the end, you'll receive results, awards, and the playlist for a keepsake!</li>
      </ol>
    </details>
    <details class="scoring">
      <summary>Scoring rules</summary>
      <p>Scoring rules are borrowed from <a href="https://en.wikipedia.org/wiki/Dixit_(board_game)" target="_blank">Dixit board game</a>. <br><tt>Tl;dr:</tt> be recognisable, but not obvious! </p>
      <ol>
        <li>Everybody guessed the author: the author gets 0, and each guesser gets 2.</li>
        <li>Nobody guessed the author: the author gets 0, and each of the others gets 2.</li>
        <li>Some but not all guessed: the author gets 3, and each correct guesser gets 3.</li>
      </ol>
      <p class="muted">Bonus (decoy) points are TBA.</p>
    </details>

    <p v-if="session.notice" class="banner">{{ session.notice }}</p>
    <p v-if="messages[loginStatus]" class="error">{{ messages[loginStatus] }}</p>

    <!-- Two columns side by side (they stack on very narrow screens, see style.css) -->
    <div class="columns">
    <section>
      <h2>Join a game</h2>
      <router-link class="button primary" to="/join">Enter a code</router-link>
    </section>

    <section>
      <h2>Host a game</h2>
      <div v-if="hostName">
        <p>Logged in as <strong>{{ hostName }}</strong></p>
        <router-link class="button primary" to="/new">Create a game</router-link>
        <button class="link" @click="logout">Log out</button>
      </div>
      <!-- A normal link, not fetch(): the browser has to leave for Spotify's page. -->
      <a v-else class="button" :href="apiUrl('/auth/login')">Log in with Spotify</a>
    <ul>
      <li class="muted">Minimum 3 players</li>
      <li class="muted">Hosting requires spotify premium account</li>
    </ul>
    </section>
    </div>
  </main>
</template>
