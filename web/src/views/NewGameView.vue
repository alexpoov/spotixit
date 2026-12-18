<!--
  NewGameView.vue - the Host creates a game: how many songs each player adds,
  what is shown during the game, and the Host's own nickname and avatar.
-->
<script setup>
import { ref, shallowRef, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { api, apiUrl, apiSendImage } from '../lib/api.js'
import { loadPhoto, photoToJpeg } from '../lib/photo.js'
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

// Playlist: a name (with a "dice" for funny ones) and a cover template.
const playlistName = ref('')
const covers = ref([])      // file names of the templates
const coverFile = ref('')   // the chosen template ('' when Auto or a photo is chosen)

// Which kind of cover is chosen: 'auto' (a generated gradient), 'photo' (the Host's own) or 'template'.
const coverKind = ref('auto')
// Tapping Auto rolls a new number; the server turns it into one of several gradient styles.
const newSeed = () => Math.floor(Math.random() * 1_000_000)
const autoSeed = ref(newSeed())

// The Host's own photo. `shallowRef` = reactive only when the whole value is replaced
// (a big image object does not need Vue to watch inside it).
const fileInput = ref(null)
const photoBitmap = shallowRef(null)  // the decoded picture, kept so rotating does not decode again
const photoTurns = ref(0)             // quarter turns clockwise
const photoBlob = shallowRef(null)    // the small JPEG that will be uploaded
const photoPreviewUrl = ref('')       // what the server's preview looks like (a blob: URL)
const photoError = ref('')

function pickAuto() {
  coverKind.value = 'auto'
  coverFile.value = ''
  autoSeed.value = newSeed()
}
function pickTemplate(file) {
  coverKind.value = 'template'
  coverFile.value = file
}
// Choosing "Photo" only switches the mode. The Host sees the privacy note first and
// opens the gallery from the placeholder square (or can not create the game without a photo).
function pickPhoto() {
  coverKind.value = 'photo'
}
// "Reset photo": forget the chosen picture and show the "click to upload" square again.
function resetPhoto() {
  clearTimeout(photoTimer)
  photoRequest++ // an answer that is still on its way must not bring the old photo back
  photoBitmap.value?.close()
  photoBitmap.value = null
  photoBlob.value = null
  photoTurns.value = 0
  photoError.value = ''
  if (photoPreviewUrl.value) URL.revokeObjectURL(photoPreviewUrl.value)
  photoPreviewUrl.value = ''
}
const needsPhoto = () => coverKind.value === 'photo' && !photoBlob.value
async function onFile(event) {
  const file = event.target.files[0]
  event.target.value = '' // so choosing the same file again still fires "change"
  if (!file) return
  photoError.value = ''
  try {
    photoBitmap.value = await loadPhoto(file)
    photoTurns.value = 0
    photoBlob.value = await photoToJpeg(photoBitmap.value, 0)
    coverFile.value = ''
    coverKind.value = 'photo'
  } catch {
    photoError.value = 'This picture could not be opened. Try a JPEG or PNG.'
  }
}
async function rotatePhoto() {
  photoTurns.value = (photoTurns.value + 1) % 4
  photoBlob.value = await photoToJpeg(photoBitmap.value, photoTurns.value)
}

async function rollDice() {
  try {
    playlistName.value = (await api('GET', '/playlist/names/random')).name
  } catch {
    // keep what is there
  }
}

// The big preview shows the chosen cover with the typed name drawn on it. The
// server draws it, so we ask only after the Host stopped typing for a moment.
const previewTitle = ref('')
let previewTimer = null
watch(playlistName, (name) => {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(() => { previewTitle.value = name }, 500)
})
onBeforeUnmount(() => {
  clearTimeout(previewTimer)
  clearTimeout(photoTimer)
  if (photoPreviewUrl.value) URL.revokeObjectURL(photoPreviewUrl.value)
})

const previewSrc = () => {
  const seed = coverKind.value === 'auto' ? `&seed=${autoSeed.value}` : ''
  return apiUrl(`/playlist/covers/preview?title=${encodeURIComponent(previewTitle.value)}&file=${encodeURIComponent(coverFile.value)}${seed}`)
}

// The photo preview is made by the server too (the same drawing code as the real cover),
// so the photo is sent for it. Wait a moment after the last change, and ignore answers
// that arrive late (a newer request is already on its way).
let photoTimer = null
let photoRequest = 0
function schedulePhotoPreview() {
  clearTimeout(photoTimer)
  if (coverKind.value !== 'photo' || !photoBlob.value) return
  photoTimer = setTimeout(async () => {
    const mine = ++photoRequest
    try {
      const blob = await apiSendImage('POST', `/playlist/covers/preview-photo?title=${encodeURIComponent(previewTitle.value)}`, photoBlob.value, { as: 'blob' })
      if (mine !== photoRequest) return
      if (photoPreviewUrl.value) URL.revokeObjectURL(photoPreviewUrl.value)
      photoPreviewUrl.value = URL.createObjectURL(blob)
      photoError.value = ''
    } catch (err) {
      if (mine === photoRequest) photoError.value = err.message
    }
  }, 400)
}
watch([coverKind, photoBlob, previewTitle], schedulePhotoPreview)
const thumbSrc = (file) => apiUrl(`/playlist/covers/files/${encodeURIComponent(file)}`)

onMounted(async () => {
  try {
    // Must be logged in with Spotify; prefill the nickname with the Spotify name.
    nickname.value = (await api('GET', '/auth/me')).displayName
  } catch {
    router.replace('/')
    return
  }
  try {
    covers.value = (await api('GET', '/playlist/covers')).covers
    if (covers.value.length) pickTemplate(covers.value[0])
  } catch {
    // no templates: the generated cover is used
  }
})

async function submit() {
  if (needsPhoto()) return // the browser's form check already stops this; kept as a safety net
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
      playlistName: playlistName.value,
      coverFile: coverKind.value === 'template' ? coverFile.value : '',
      coverSeed: coverKind.value === 'auto' ? autoSeed.value : undefined,
    })
    // The room exists now (and so does our login for it), so the photo can be uploaded.
    // If that fails we stay here: pressing "Create game" again replaces the empty lobby.
    if (coverKind.value === 'photo') await apiSendImage('PUT', '/playlist/photo', photoBlob.value)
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

      <fieldset>
        <legend>Playlist</legend>
        <label>
          Name
          <span class="name-row">
            <input v-model="playlistName" maxlength="100" placeholder="e.g. Friday night" required />
            <button type="button" class="dice" title="Roll a funny name" @click="rollDice">&#127922;</button>
          </span>
        </label>

        <p class="muted">Cover</p>
        <!-- Photo mode without a photo: a square to tap (it opens the gallery) instead of the preview. -->
        <div v-if="needsPhoto()" class="placeholder-wrap">
          <button type="button" class="preview placeholder" @click="fileInput.click()">
            <span class="camera">&#128247;</span>
            Click to upload photo
          </button>
          <!-- An invisible text field that is "invalid" while there is no photo. When the Host presses
               "Create game", the browser itself refuses to submit and shows its usual validation
               bubble next to the square, exactly like for the required playlist name above.
               It disappears (v-if) as soon as a photo is chosen. -->
          <input
            class="photo-required"
            tabindex="-1"
            aria-hidden="true"
            :ref="(el) => el?.setCustomValidity('Please upload a photo')"
          />
        </div>
        <img v-else class="preview" :src="coverKind === 'photo' ? (photoPreviewUrl || undefined) : previewSrc()" alt="Cover preview" />
        <div v-if="coverKind === 'photo' && photoBlob" class="photo-tools">
          <button type="button" @click="rotatePhoto">&#8635; Rotate</button>
          <button type="button" @click="resetPhoto">Reset photo</button>
        </div>
        <div class="thumbs">
          <button
            type="button"
            class="thumb generated"
            :class="{ selected: coverKind === 'auto' }"
            title="A random gradient: tap again for another"
            @click="pickAuto"
          >Auto</button>
          <button
            type="button"
            class="thumb generated"
            :class="{ selected: coverKind === 'photo' }"
            title="Use a photo from your gallery"
            @click="pickPhoto"
          >Upload photo</button>
        </div>
        <input ref="fileInput" type="file" accept="image/*" hidden @change="onFile" />
        <p v-if="photoError" class="error">{{ photoError }}</p>
        <p v-if="coverKind === 'photo'" class="muted privacy">
          Your photo is used only for this playlist's cover. It is deleted from our server,
          together with the rest of the game data, about 24 hours after the game.
        </p>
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

<style scoped>
.name-row {
  display: flex;
  gap: 0.5rem;
}
.name-row input {
  flex: 1;
  min-width: 0;
}
.dice {
  padding: 0.4rem 0.8rem;
  font-size: 1.3rem;
}
.preview {
  display: block;
  width: 100%;
  max-width: 280px;
  aspect-ratio: 1;
  margin: 0 auto 0.75rem;
  border-radius: 10px;
  background: rgba(127, 127, 127, 0.2);
}
/* "Click to upload photo" square: same size as the preview, dashed so it looks tappable. */
.placeholder-wrap {
  position: relative;
  max-width: 280px;
  margin: 0 auto 0.75rem;
}
.placeholder-wrap .preview {
  margin: 0;
  max-width: none;
}
.photo-required {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  pointer-events: none;
  border: 0;
}
.placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  box-sizing: border-box;
  border: 2px dashed rgba(127, 127, 127, 0.6);
  font-size: 1rem;
  cursor: pointer;
}
.camera {
  font-size: 3rem;
}
.photo-tools {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-bottom: 0.75rem;
}
.privacy {
  font-size: 0.85rem;
  margin: 0.6rem 0 0;
}
.thumbs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.thumb {
  width: 56px;
  height: 56px;
  padding: 0;
  border-radius: 10px;
  border: 3px solid transparent;
  overflow: hidden;
  font-size: 0.75rem;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
/* Auto and Photo get a dark gray rounded frame (the template thumbnails are pictures and need none).
   When one of them is selected, the green frame below wins. */
.thumb.generated {
  border-color: #555;
}
.thumb.selected {
  border-color: var(--green);
}
</style>
