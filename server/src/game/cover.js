// server/src/game/cover.js
// Makes the playlist cover: a background with the playlist title and the date
// drawn on it. The background is one of
//   - a template picture from assets/covers/,
//   - the Host's own photo (cropped to a square, dimmed and vignetted so the text stays readable),
//   - a generated gradient ("Auto"; several styles, picked by a seed).
//
// `sharp` does the image work. The text is an SVG laid on top of the picture.
// NOTE for the server: SVG text is drawn with the fonts installed on the machine.
// A minimal Linux server may have none (you would see empty boxes instead of
// letters), so install one, e.g.:  sudo apt install fonts-dejavu-core

import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

export const COVER_SIZE = 640
// Spotify accepts at most 256 KB AFTER base64 encoding (which adds a third),
// so the raw JPEG must stay under ~190 KB. We keep a margin.
export const MAX_COVER_BYTES = 180 * 1024

// A photo is refused if it has more pixels than this (a "decompression bomb"
// is a tiny file that unpacks to gigabytes). The browser shrinks photos to about
// 1200 px before uploading, so real uploads are far below it.
const MAX_PHOTO_PIXELS = 40_000_000

/** The uploaded picture is not usable (not a JPEG, broken, or absurdly large). */
export class BadPhotoError extends Error {}

const IMAGE_EXT = /\.(jpe?g|png)$/i

/** File names of the templates in the covers folder. */
export function listCovers(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => IMAGE_EXT.test(f)).sort()
  } catch {
    return []
  }
}

/**
 * Full path of a template, or null. The name must be one of the files in the
 * folder - this is what stops "../../etc/passwd" style tricks.
 */
export function resolveCover(dir, file) {
  if (!file || !listCovers(dir).includes(file)) return null
  return path.join(dir, file)
}

/** Splits a title into lines of at most `maxChars` characters, cutting very long ones with "...". */
export function wrapTitle(title, maxChars = 16, maxLines = 4) {
  const words = [...title.trim().replace(/\s+/g, ' ')].join('').split(' ')
  const lines = []
  let line = ''
  for (let word of words) {
    while ([...word].length > maxChars) { // a single huge word: break it
      if (line) { lines.push(line); line = '' }
      const chars = [...word]
      lines.push(chars.slice(0, maxChars).join(''))
      word = chars.slice(maxChars).join('')
    }
    if (!line) line = word
    else if ([...line].length + 1 + [...word].length <= maxChars) line += ` ${word}`
    else { lines.push(line); line = word }
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = [...kept[maxLines - 1]].slice(0, maxChars - 1).join('') + '…'
    return kept
  }
  return lines
}

const escapeXml = (text) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]))

// How many "Auto" styles there are (see generatedBackground).
export const AUTO_STYLES = 5

// A background for when there is no template and no photo. With a `seed` (a number the
// browser rolls when the Host taps "Auto") the style and the colours come from the seed;
// without it (old rooms) the colours come from the title, in the first style.
function generatedBackground(title, seed) {
  const hash = createHash('sha256').update(seed == null ? title : `seed:${seed}`).digest()
  const color = (i) => `hsl(${Math.round((hash[i] / 255) * 360)}, 65%, ${40 + (hash[i + 1] % 15)}%)`
  const style = seed == null ? 0 : Math.abs(seed) % AUTO_STYLES
  const [c0, c2, c4] = [color(0), color(2), color(4)]

  const fills = [
    // 0: diagonal, two colours
    `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`,
    // 1: a glow from the upper left corner
    `<radialGradient id="g" cx="0.25" cy="0.2" r="1"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c2}"/></radialGradient>`,
    // 2: "sunset": three colours from top to bottom
    `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c0}"/><stop offset="0.55" stop-color="${c2}"/><stop offset="1" stop-color="${c4}"/></linearGradient>`,
    // 3: two colours with a soft diagonal band between them
    `<linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="${c0}"/><stop offset="0.42" stop-color="${c0}"/><stop offset="0.58" stop-color="${c2}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`,
    // 4: a base colour with two blurry blobs of other colours
    `<radialGradient id="g" cx="0.15" cy="0.85" r="0.75"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient>
     <radialGradient id="g2" cx="0.9" cy="0.15" r="0.65"><stop offset="0" stop-color="${c4}"/><stop offset="1" stop-color="${c4}" stop-opacity="0"/></radialGradient>`,
  ]
  const shapes = style === 4
    ? `<rect width="100%" height="100%" fill="${c0}"/><rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#g2)"/>`
    : `<rect width="100%" height="100%" fill="url(#g)"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_SIZE}" height="${COVER_SIZE}"><defs>${fills[style]}</defs>${shapes}</svg>`
  return sharp(Buffer.from(svg))
}

// The Host's photo as a square: a smart crop (`attention` keeps the part of the
// picture with the most detail, usually the faces). `rotate()` applies the camera's
// rotation flag, and the output never carries the photo's metadata (GPS location etc.),
// because sharp drops it unless asked to keep it.
async function photoBackground(buffer) {
  try {
    const input = sharp(buffer, { limitInputPixels: MAX_PHOTO_PIXELS })
    const meta = await input.metadata()
    if (meta.format !== 'jpeg') throw new BadPhotoError('send a JPEG picture')
    return input.rotate().resize(COVER_SIZE, COVER_SIZE, { fit: 'cover', position: sharp.strategy.attention })
  } catch (err) {
    if (err instanceof BadPhotoError) throw err
    throw new BadPhotoError('that picture could not be read')
  }
}

/**
 * @param {object} args
 * @param {string|null} args.templatePath  full path of a template image, or null
 * @param {Buffer|null} [args.photo]       the Host's own photo (JPEG); wins over the template
 * @param {number|null} [args.seed]        picks the style of the generated background
 * @param {string} args.title
 * @param {string} args.dateText           e.g. "17 Dec 2026"
 * @returns {Promise<Buffer>} a JPEG, COVER_SIZE x COVER_SIZE, under MAX_COVER_BYTES
 */
export async function renderCover({ templatePath, photo = null, seed = null, title, dateText }) {
  const lines = wrapTitle(title)
  const fontSize = lines.length <= 2 ? 64 : lines.length === 3 ? 54 : 46
  const lineHeight = Math.round(fontSize * 1.15)
  const padding = 40
  const dateY = COVER_SIZE - padding
  const firstLineY = dateY - 48 - (lines.length - 1) * lineHeight

  // Dark band at the bottom keeps the white text readable on any picture.
  const bandTop = firstLineY - fontSize - 30
  // Each text is drawn twice: first a blurred black copy (the shadow), then the white text on top.
  const shadowed = (x, y, size, weight, opacity, content) =>
    `<text x="${x + 2}" y="${y + 3}" font-size="${size}" font-weight="${weight}" fill="black" fill-opacity="0.8" filter="url(#blur)">${content}</text>` +
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="white" fill-opacity="${opacity}">${content}</text>`
  const text = lines.map((line, i) => shadowed(padding, firstLineY + i * lineHeight, fontSize, 700, 1, escapeXml(line))).join('')
  // A photo can be bright anywhere: dim it a little and darken the corners (a vignette).
  const photoShade = photo
    ? `<rect width="100%" height="100%" fill="black" fill-opacity="0.18"/><rect width="100%" height="100%" fill="url(#vignette)"/>`
    : ''
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_SIZE}" height="${COVER_SIZE}" font-family="Helvetica, Arial, DejaVu Sans, sans-serif">
    <defs>
    <filter id="blur" x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur stdDeviation="4"/></filter>
    <radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75">
      <stop offset="0.45" stop-color="black" stop-opacity="0"/><stop offset="0.7" stop-color="black" stop-opacity="0.1"/>
      <stop offset="0.9" stop-color="black" stop-opacity="0.3"/><stop offset="1" stop-color="black" stop-opacity="0.5"/>
    </radialGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="black" stop-opacity="0"/><stop offset="0.35" stop-color="black" stop-opacity="0.6"/><stop offset="1" stop-color="black" stop-opacity="0.75"/>
    </linearGradient></defs>
    ${photoShade}
    <rect x="0" y="${bandTop}" width="${COVER_SIZE}" height="${COVER_SIZE - bandTop}" fill="url(#shade)"/>
    ${text}
    ${shadowed(padding, dateY, 28, 400, 0.85, escapeXml(dateText))}
  </svg>`

  const base = photo
    ? (await photoBackground(photo)).flatten({ background: '#222' })
    : templatePath
      ? sharp(templatePath).resize(COVER_SIZE, COVER_SIZE, { fit: 'cover' }).flatten({ background: '#222' })
      : generatedBackground(title, seed)
  const withText = await base.composite([{ input: Buffer.from(overlay) }]).png().toBuffer()

  // Lower the JPEG quality step by step until it is small enough for Spotify.
  for (const quality of [85, 75, 65, 55, 45, 35]) {
    const jpeg = await sharp(withText).jpeg({ quality }).toBuffer()
    if (jpeg.length <= MAX_COVER_BYTES) return jpeg
  }
  throw new Error('could not make the cover small enough')
}
