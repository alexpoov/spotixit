<!--
  HomeView.vue - the head page. For now it only calls GET /api/health to prove
  that frontend and backend are connected (checkpoint of phase 0).
-->
<script setup>
import { ref, onMounted } from 'vue'

// `ref` makes a reactive variable: when `status.value` changes, the template
// below re-renders by itself. (No manual DOM updates, unlike plain JS.)
const status = ref('checking...')

// onMounted runs once, right after the component appears on the page.
onMounted(async () => {
  try {
    const res = await fetch('/api/health') // async/await: wait for the answer without blocking the page
    const data = await res.json()
    status.value = data.ok ? 'backend is alive' : 'backend answered, but not ok'
  } catch (err) {
    status.value = 'backend is unreachable'
  }
})
</script>

<template>
  <main>
    <h1>spotixit</h1>
    <p>{{ status }}</p>
  </main>
</template>
