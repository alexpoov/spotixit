<!--
  Avatar.vue - shows one avatar. The value is either "emoji:🦊" or the name of
  an image file from assets/avatars (served by the backend).
-->
<script setup>
import { computed } from 'vue'
import { apiUrl } from '../lib/api.js'

// defineProps declares what the parent passes in, like function arguments.
const props = defineProps({
  avatar: { type: String, default: '' },
  size: { type: Number, default: 40 },
})

const isEmoji = computed(() => props.avatar.startsWith('emoji:'))
const emoji = computed(() => props.avatar.slice('emoji:'.length))
const src = computed(() => apiUrl(`/avatars/files/${encodeURIComponent(props.avatar)}`))
</script>

<template>
  <span class="avatar" :style="{ width: size + 'px', height: size + 'px', fontSize: size * 0.7 + 'px' }">
    <template v-if="isEmoji">{{ emoji }}</template>
    <img v-else-if="avatar" :src="src" alt="" />
  </span>
</template>

<style scoped>
.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(127, 127, 127, 0.15);
  overflow: hidden;
  flex-shrink: 0;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
