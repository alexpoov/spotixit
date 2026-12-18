// server/src/game/cover.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { wrapTitle, renderCover, listCovers, resolveCover, BadPhotoError, AUTO_STYLES, COVER_SIZE, MAX_COVER_BYTES } from './cover.js'
import { listNames, randomName } from './playlistNames.js'

test('wrapTitle breaks lines, splits huge words and cuts too long titles', () => {
  assert.deepEqual(wrapTitle('Guess Who Picked This Banger', 16), ['Guess Who Picked', 'This Banger'])
  assert.deepEqual(wrapTitle('Supercalifragilisticexpialidocious', 16), ['Supercalifragili', 'sticexpialidocio', 'us'])
  const long = wrapTitle('one two three four five six seven eight nine ten eleven twelve thirteen', 8, 3)
  assert.equal(long.length, 3)
  assert.ok(long[2].endsWith('…'))
  assert.deepEqual(wrapTitle('  spaced    out  '), ['spaced out'])
})

test('renderCover makes a square JPEG that fits Spotify, with a template or without', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'covers-'))
  // a noisy template, to be hard to compress
  const noise = Buffer.alloc(800 * 600 * 3)
  for (let i = 0; i < noise.length; i++) noise[i] = Math.floor(Math.random() * 256)
  await sharp(noise, { raw: { width: 800, height: 600, channels: 3 } }).jpeg().toFile(path.join(dir, 'noisy.jpg'))

  for (const templatePath of [path.join(dir, 'noisy.jpg'), null]) {
    const jpeg = await renderCover({ templatePath, title: 'Tom & "Jerry" <3 ąę 🎵', dateText: '17 Dec 2026' })
    const meta = await sharp(jpeg).metadata()
    assert.equal(meta.format, 'jpeg')
    assert.equal(meta.width, COVER_SIZE)
    assert.equal(meta.height, COVER_SIZE)
    assert.ok(jpeg.length <= MAX_COVER_BYTES, `too big: ${jpeg.length}`)
    // base64 grows the data by a third; Spotify's limit is 256 KB after that
    assert.ok(jpeg.toString('base64').length <= 256 * 1024)
  }
})

test('cover templates: only real files of the folder can be used', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'covers-'))
  fs.writeFileSync(path.join(dir, 'a.jpg'), 'x')
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x')
  assert.deepEqual(listCovers(dir), ['a.jpg'])
  assert.equal(resolveCover(dir, 'a.jpg'), path.join(dir, 'a.jpg'))
  assert.equal(resolveCover(dir, '../a.jpg'), null)
  assert.equal(resolveCover(dir, 'notes.txt'), null)
  assert.equal(resolveCover(dir, null), null)
  assert.deepEqual(listCovers('/nonexistent'), [])
})

test('playlist names: comments and blank lines are ignored, a missing file falls back', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'names-')), 'names.txt')
  fs.writeFileSync(file, '# comment\n\n  First  \nSecond\n')
  assert.deepEqual(listNames(file), ['First', 'Second'])
  assert.ok(['First', 'Second'].includes(randomName(file)))
  assert.ok(randomName('/nonexistent').length > 0)
})

// A fake "phone photo": portrait, noisy (hard to compress), with a GPS-like EXIF block.
async function fakePhoto({ width = 900, height = 1200, format = 'jpeg' } = {}) {
  const noise = Buffer.alloc(width * height * 3)
  for (let i = 0; i < noise.length; i++) noise[i] = Math.floor(Math.random() * 256)
  const img = sharp(noise, { raw: { width, height, channels: 3 } })
  return format === 'png'
    ? img.png().toBuffer()
    : img.jpeg().withExif({ IFD0: { Copyright: 'secret-owner' } }).toBuffer()
}

test('a photo becomes a square cover that fits Spotify and carries no metadata', async () => {
  const photo = await fakePhoto()
  assert.ok((await sharp(photo).metadata()).exif, 'the test photo has EXIF')

  const jpeg = await renderCover({ photo, title: 'Photo night', dateText: '18 Dec 2026' })
  const meta = await sharp(jpeg).metadata()
  assert.equal(meta.format, 'jpeg')
  assert.equal(meta.width, COVER_SIZE)
  assert.equal(meta.height, COVER_SIZE)
  assert.ok(jpeg.length <= MAX_COVER_BYTES, `too big: ${jpeg.length}`)
  assert.equal(meta.exif, undefined) // the photo's metadata (GPS, camera, name) is gone
  assert.ok(!jpeg.includes('secret-owner'))
})

test('a landscape photo works too, and a broken or non-JPEG picture is refused', async () => {
  const wide = await renderCover({ photo: await fakePhoto({ width: 1200, height: 500 }), title: 'Wide', dateText: 'x' })
  assert.equal((await sharp(wide).metadata()).width, COVER_SIZE)

  for (const bad of [Buffer.from('not a picture'), await fakePhoto({ format: 'png' }), Buffer.alloc(0)]) {
    await assert.rejects(renderCover({ photo: bad, title: 'T', dateText: 'x' }), BadPhotoError)
  }
})

test('Auto has several styles: each seed picks one, the same seed repeats, no seed keeps the old look', async () => {
  const render = (seed) => renderCover({ templatePath: null, title: 'Same title', dateText: '18 Dec 2026', seed })
  const styles = await Promise.all(Array.from({ length: AUTO_STYLES }, (_, i) => render(i)))
  assert.equal(new Set(styles.map((b) => b.toString('base64'))).size, AUTO_STYLES)
  for (const jpeg of styles) assert.equal((await sharp(jpeg).metadata()).width, COVER_SIZE)

  assert.deepEqual(await render(2), await render(2)) // the same seed always gives the same cover
  // the style repeats every AUTO_STYLES seeds, but the colours come from the seed
  assert.notDeepEqual(await render(2), await render(2 + AUTO_STYLES))
  assert.ok((await render(undefined)).length > 0) // old rooms: no seed
})
