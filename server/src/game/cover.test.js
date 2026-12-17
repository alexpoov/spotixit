// server/src/game/cover.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { wrapTitle, renderCover, listCovers, resolveCover, COVER_SIZE, MAX_COVER_BYTES } from './cover.js'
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
