// server/src/game/scoring.test.js
// Read these tests to check that the rules are what you want.
import test from 'node:test'
import assert from 'node:assert/strict'
import { scoreRound } from './scoring.js'

// players 1..4, author is player 1 unless said otherwise
const players = [1, 2, 3, 4]
const vote = (voterId, votedForId) => ({ voterId, votedForId })

test('mixed: author and correct guessers get 3, wrong guessers 0', () => {
  const r = scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 1), vote(3, 4), vote(4, 2)] })
  assert.equal(r.outcome, 'mixed')
  assert.deepEqual(r.points, { 1: 3, 2: 3, 3: 0, 4: 0 })
  assert.deepEqual(r.correctIds, [2])
})

test('everybody guessed right: author 0, others 2', () => {
  const r = scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 1), vote(3, 1), vote(4, 1)] })
  assert.equal(r.outcome, 'all')
  assert.deepEqual(r.points, { 1: 0, 2: 2, 3: 2, 4: 2 })
})

test('nobody guessed right: author 0, others 2', () => {
  const r = scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 3), vote(3, 4), vote(4, 2)] })
  assert.equal(r.outcome, 'none')
  assert.deepEqual(r.points, { 1: 0, 2: 2, 3: 2, 4: 2 })
})

test('the bonus for all / nobody is configurable', () => {
  const r = scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 3), vote(3, 4), vote(4, 2)], allOrNoneBonus: 1 })
  assert.deepEqual(r.points, { 1: 0, 2: 1, 3: 1, 4: 1 })
})

test('3 players (the minimum) work', () => {
  const r = scoreRound({ authorId: 2, playerIds: [1, 2, 3], votes: [vote(1, 2), vote(3, 1)] })
  assert.deepEqual(r.points, { 1: 3, 2: 3, 3: 0 })
})

test('a player who did not vote gets 0 and counts as a wrong guess', () => {
  // 2 and 3 are right, 4 did not vote -> mixed, so 4 simply gets 0
  const mixed = scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 1), vote(3, 1)] })
  assert.equal(mixed.outcome, 'mixed')
  assert.deepEqual(mixed.points, { 1: 3, 2: 3, 3: 3, 4: 0 })

  // nobody voted at all -> "none": the author gets 0 and no one earns anything
  const silent = scoreRound({ authorId: 1, playerIds: players, votes: [] })
  assert.equal(silent.outcome, 'none')
  assert.deepEqual(silent.points, { 1: 0, 2: 0, 3: 0, 4: 0 })

  // nobody guessed right, but 2 and 3 voted: they get the consolation, 4 does not
  const none = scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 3), vote(3, 2)] })
  assert.deepEqual(none.points, { 1: 0, 2: 2, 3: 2, 4: 0 })
})

test('invalid input throws', () => {
  assert.throws(() => scoreRound({ authorId: 9, playerIds: players, votes: [] }), /author/)
  assert.throws(() => scoreRound({ authorId: 1, playerIds: players, votes: [vote(1, 2)] }), /author cannot vote/)
  assert.throws(() => scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 2)] }), /themselves/)
  assert.throws(() => scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 7)] }), /unknown/)
  assert.throws(() => scoreRound({ authorId: 1, playerIds: players, votes: [vote(2, 1), vote(2, 3)] }), /more than one/)
})
