<!--
  ProfileEditor.vue - "You": change your own nickname and icon in the lobby.

  There is no Save button: a click on an icon is sent at once, and typing in the
  name field is sent a moment after you stop (or when you leave the field / press Enter).
  The server is the judge: it refuses a taken name, and after the Host presses Start it
  refuses everything (the lobby is the only place where names and icons can change).
-->
<script setup>
import { ref, watch, onBeforeUnmount } from 'vue'
import { useSessionStore } from '../stores/session.js'
import AvatarPicker from './AvatarPicker.vue'

const session = useSessionStore()

const nickname = ref(session.me.nickname)
const avatar = ref(session.me.avatar)
const status = ref('')  // '' | 'saving' | 'saved'
const error = ref('')

// Saves run one after another, so two quick clicks can never arrive in the wrong order
// (the last click must win). A promise chain is a simple queue.
let queue = Promise.resolve()
let doneTimer = null
function save(patch) {
  queue = queue.then(async () => {
    status.value = 'saving'
    error.value = ''
    try {
      await session.updateProfile(patch)
      status.value = 'saved'
      clearTimeout(doneTimer)
      doneTimer = setTimeout(() => { status.value = '' }, 1500)
    } catch (err) {
      status.value = ''
      error.value = err.message // e.g. "this nickname is already taken in the room"
    }
  })
}

// A new icon: send it at once (nothing to wait for).
watch(avatar, (value) => {
  if (value && value !== session.me.avatar) save({ avatar: value })
})

// A new name: wait until the typing pauses. `flush` sends it right away (blur / Enter).
let typingTimer = null
const cleaned = () => nickname.value.trim().replace(/\s+/g, ' ')
function flush() {
  clearTimeout(typingTimer)
  const name = cleaned()
  if (name && name !== session.me.nickname) save({ nickname: name })
}
watch(nickname, () => {
  clearTimeout(typingTimer)
  typingTimer = setTimeout(flush, 600)
})

onBeforeUnmount(() => {
  clearTimeout(typingTimer)
  clearTimeout(doneTimer)
})
</script>

<template>
  <section>
    <h2>Your name and icon</h2>
    <label>
      Name
      <input v-model="nickname" maxlength="24" @blur="flush" @keydown.enter.prevent="flush" />
    </label>
    <div class="icons">
      <AvatarPicker v-model="avatar" />
    </div>
    <p class="muted small status">
      <span v-if="error" class="error">{{ error }}</span>
      <span v-else-if="status === 'saving'">Saving...</span>
      <span v-else-if="status === 'saved'">Saved &#10003;</span>
      <span v-else>You can change them until the host starts the game.</span>
    </p>
  </section>
</template>

<style scoped>
.small {
  font-size: 0.8rem;
}
/* The selected icon has a frame; without this it almost touches the name field. */
.icons {
  margin-top: 0.9rem;
}
.status {
  min-height: 1.2em;
}
</style>
