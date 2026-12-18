// web/src/lib/photo.js
// Prepares the Host's photo for the cover, in the browser, BEFORE it is uploaded.
//
// Why here and not on the server: a phone photo is 3-12 MB, which is slow on
// mobile data. The browser shrinks it to ~1200 px (a few hundred KB) and applies
// the rotation the Host chose, using a <canvas> (an invisible drawing board).
// The server then only has to crop it to a square and draw the title.

const MAX_SIDE = 1200

/**
 * Decodes the picked file. `createImageBitmap` already applies the camera's
 * rotation flag, so a photo taken in portrait mode arrives upright.
 * Throws when the browser cannot read the format.
 */
export const loadPhoto = (file) => createImageBitmap(file)

/**
 * Draws the picture turned `quarterTurns` x 90 degrees clockwise, at most
 * MAX_SIDE px on the long side, and returns it as a JPEG Blob.
 */
export function photoToJpeg(bitmap, quarterTurns = 0) {
  const turned = quarterTurns % 2 === 1
  const w = turned ? bitmap.height : bitmap.width
  const h = turned ? bitmap.width : bitmap.height
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2) // rotate around the centre
  ctx.rotate((quarterTurns * Math.PI) / 2)
  const drawW = Math.round(bitmap.width * scale)
  const drawH = Math.round(bitmap.height * scale)
  ctx.drawImage(bitmap, -drawW / 2, -drawH / 2, drawW, drawH)

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not prepare the picture'))), 'image/jpeg', 0.85)
  })
}
