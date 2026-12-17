// server/src/game/cover.js
// Makes the playlist cover: a template picture with the playlist title and the
// date drawn on it (or a generated colourful background when there is no template).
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

// A background for when there is no template: two colours taken from a hash of the title.
function generatedBackground(title) {
  const hash = createHash('sha256').update(title).digest()
  const color = (i) => `hsl(${Math.round((hash[i] / 255) * 360)}, 65%, ${40 + (hash[i + 1] % 15)}%)`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_SIZE}" height="${COVER_SIZE}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${color(0)}"/><stop offset="1" stop-color="${color(2)}"/>
    </linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/></svg>`
  return sharp(Buffer.from(svg))
}

/**
 * @param {object} args
 * @param {string|null} args.templatePath  full path of a template image, or null for a generated background
 * @param {string} args.title
 * @param {string} args.dateText           e.g. "17 Dec 2026"
 * @returns {Promise<Buffer>} a JPEG, COVER_SIZE x COVER_SIZE, under MAX_COVER_BYTES
 */
export async function renderCover({ templatePath, title, dateText }) {
  const lines = wrapTitle(title)
  const fontSize = lines.length <= 2 ? 64 : lines.length === 3 ? 54 : 46
  const lineHeight = Math.round(fontSize * 1.15)
  const padding = 40
  const dateY = COVER_SIZE - padding
  const firstLineY = dateY - 48 - (lines.length - 1) * lineHeight

  // Dark band at the bottom keeps the white text readable on any picture.
  const bandTop = firstLineY - fontSize - 30
  const text = lines.map((line, i) =>
    `<text x="${padding}" y="${firstLineY + i * lineHeight}" font-size="${fontSize}" font-weight="700" fill="white">${escapeXml(line)}</text>`,
  ).join('')
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_SIZE}" height="${COVER_SIZE}" font-family="Helvetica, Arial, DejaVu Sans, sans-serif">
    <defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="black" stop-opacity="0"/><stop offset="0.35" stop-color="black" stop-opacity="0.6"/><stop offset="1" stop-color="black" stop-opacity="0.75"/>
    </linearGradient></defs>
    <rect x="0" y="${bandTop}" width="${COVER_SIZE}" height="${COVER_SIZE - bandTop}" fill="url(#shade)"/>
    ${text}
    <text x="${padding}" y="${dateY}" font-size="28" fill="white" fill-opacity="0.85">${escapeXml(dateText)}</text>
  </svg>`

  const base = templatePath
    ? sharp(templatePath).resize(COVER_SIZE, COVER_SIZE, { fit: 'cover' }).flatten({ background: '#222' })
    : generatedBackground(title)
  const withText = await base.composite([{ input: Buffer.from(overlay) }]).png().toBuffer()

  // Lower the JPEG quality step by step until it is small enough for Spotify.
  for (const quality of [85, 75, 65, 55, 45, 35]) {
    const jpeg = await sharp(withText).jpeg({ quality }).toBuffer()
    if (jpeg.length <= MAX_COVER_BYTES) return jpeg
  }
  throw new Error('could not make the cover small enough')
}
