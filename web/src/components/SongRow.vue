<!--
  SongRow.vue - one song: cover, title, artist. The button (or anything else)
  is passed in from the parent through the default <slot />.
-->
<script setup>
defineProps({
  song: { type: Object, required: true }, // { title, artist, albumArt }
  small: { type: Boolean, default: false },
})
</script>

<template>
  <div class="row" :class="{ small }">
    <img v-if="song.albumArt" :src="song.albumArt" alt="" class="cover" loading="lazy" />
    <div v-else class="cover"></div>
    <div class="text">
      <div class="title">{{ song.title }}</div>
      <div class="artist muted">{{ song.artist }}</div>
    </div>
    <slot />
  </div>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.4rem 0;
}
.cover {
  width: 48px;
  height: 48px;
  border-radius: 6px;
  background: rgba(127, 127, 127, 0.2);
  flex-shrink: 0;
  object-fit: cover;
}
.small .cover {
  width: 36px;
  height: 36px;
}
.text {
  flex: 1;
  min-width: 0; /* lets long titles shrink and get cut instead of breaking the layout */
}
.title,
.artist {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.title {
  font-weight: 600;
}
.small .title {
  font-size: 0.9rem;
}
.artist {
  font-size: 0.85rem;
}
</style>
