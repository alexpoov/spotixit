<!--
  PlaylistCover.vue - the cover picture of the game's playlist.
  An <img src="..."> tag cannot send our Authorization header, so the picture is
  fetched with fetch() (which can), turned into a temporary local URL, and shown.
  If there is no picture, nothing is shown.
-->
<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { apiUrl, getToken } from '../lib/api.js'

defineProps({ size: { type: Number, default: 220 } })

const src = ref('')

onMounted(async () => {
  try {
    const res = await fetch(apiUrl('/playlist/cover'), { headers: { Authorization: `Bearer ${getToken()}` } })
    if (res.ok) src.value = URL.createObjectURL(await res.blob())
  } catch {
    // no cover: simply not shown
  }
})

// A blob URL keeps its picture in memory until it is released.
onBeforeUnmount(() => { if (src.value) URL.revokeObjectURL(src.value) })
</script>

<template>
  <img v-if="src" :src="src" alt="Playlist cover" class="playlist-cover" :style="{ width: size + 'px', height: size + 'px' }" />
</template>

<style scoped>
.playlist-cover {
  display: block;
  margin: 0.75rem auto;
  max-width: 100%;
  border-radius: 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
}
</style>
