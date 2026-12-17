<!--
  HomeView.vue - the head page.
  For now: shows whether the backend is alive and lets the Host log in with Spotify.
-->
<script setup>
import { ref, onMounted } from 'vue'

// BASE_URL is "/" locally and will be "/spotixit/" in production (set by Vite),
// so we never hard-code the prefix in URLs.
const api = (path) => `${import.meta.env.BASE_URL}api${path}`

// `ref` makes a reactive variable: when `x.value` changes, the template below
// re-renders by itself (no manual DOM updates, unlike plain JS).
const backend = ref('checking...')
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
    const res = await fetch(api('/health')) // async/await: wait for the answer without blocking the page
    backend.value = (await res.json()).ok ? 'backend is alive' : 'backend is not ok'
  } catch {
    backend.value = 'backend is unreachable'
  }

  // Are we logged in? (The browser sends the session cookie by itself.)
  const me = await fetch(api('/auth/me'))
  if (me.ok) hostName.value = (await me.json()).displayName
})

async function logout() {
  await fetch(api('/auth/logout'), { method: 'POST' })
  hostName.value = null
}
</script>

<template>
  <main>
    <h1>spotixit</h1>
    <p>{{ backend }}</p>

    <p v-if="messages[loginStatus]">{{ messages[loginStatus] }}</p>

    <div v-if="hostName">
      <p>Logged in as <strong>{{ hostName }}</strong></p>
      <button @click="logout">Log out</button>
    </div>
    <div v-else>
      <p>Hosting needs a Spotify Premium account.</p>
      <!-- A normal link, not fetch(): the browser has to leave for Spotify's page. -->
      <a :href="api('/auth/login')">Log in with Spotify</a>
    </div>
  </main>
</template>
