// server/src/game/awards.test.js
// Read these to check the award rules are what you want.
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeAwards } from './awards.js'

const v = (voterId, votedForId) => ({ voterId, votedForId })
const ids = (list) => list.map((x) => x.playerId)

test('best guesser: the most correct guesses, ties are shared', () => {
  // players 1..3. Round 1: author 1, round 2: author 2, round 3: author 3
  const rounds = [
    { authorId: 1, votes: [v(2, 1), v(3, 1)] }, // 2 and 3 right
    { authorId: 2, votes: [v(1, 2), v(3, 1)] }, // 1 right, 3 wrong
    { authorId: 3, votes: [v(1, 3), v(2, 1)] }, // 1 right, 2 wrong
  ]
  const a = computeAwards({ playerIds: [1, 2, 3], rounds })
  assert.deepEqual(a.bestGuesser, [{ playerId: 1, correct: 2, votes: 2 }]) // 2 correct; player 2 and 3 have 1 each
  const tie = computeAwards({ playerIds: [1, 2, 3], rounds: [
    { authorId: 1, votes: [v(2, 1), v(3, 1)] },
  ] })
  assert.deepEqual(ids(tie.bestGuesser), [2, 3])
})

test('sneakiest: fewest times caught, but caught at least once; more fooled wins a tie', () => {
  const rounds = [
    // player 1's song: caught by 2, fooled 3 and 4
    { authorId: 1, votes: [v(2, 1), v(3, 2), v(4, 2)] },
    // player 2's song: caught by everybody (too obvious)
    { authorId: 2, votes: [v(1, 2), v(3, 2), v(4, 2)] },
    // player 3's song: nobody caught it (too mysterious: not sneaky)
    { authorId: 3, votes: [v(1, 2), v(2, 1), v(4, 1)] },
    // player 4's song: caught by 1, fooled 2 and 3
    { authorId: 4, votes: [v(1, 4), v(2, 3), v(3, 2)] },
  ]
  const a = computeAwards({ playerIds: [1, 2, 3, 4], rounds })
  // players 1 and 4 were caught once each, both fooled 2 people -> they share it
  assert.deepEqual(ids(a.sneakiest), [1, 4])
  assert.ok(!ids(a.sneakiest).includes(3)) // never caught = not sneaky

  const tieBreak = computeAwards({ playerIds: [1, 2, 3, 4], rounds: [
    { authorId: 1, votes: [v(2, 1), v(3, 2), v(4, 2)] }, // caught 1, fooled 2
    { authorId: 2, votes: [v(1, 2), v(3, 1)] },          // caught 1, fooled 1
  ] })
  assert.deepEqual(ids(tieBreak.sneakiest), [1]) // the one who fooled more people
})

test('twins: both directions are needed, and the weaker direction decides', () => {
  const rounds = [
    { authorId: 1, votes: [v(3, 2), v(4, 2)] }, // 1's songs taken for 2: 2 times
    { authorId: 1, votes: [v(3, 2)] },          // ...3 times
    { authorId: 2, votes: [v(3, 1)] },          // 2's songs taken for 1: 1 time
    { authorId: 3, votes: [v(1, 4), v(2, 4)] }, // 3's songs taken for 4: 2 times
    { authorId: 4, votes: [v(1, 3), v(2, 3)] }, // 4's songs taken for 3: 2 times
  ]
  // pair 1-2: 3 and 1 (weaker 1, total 4). pair 3-4: 2 and 2 (weaker 2, total 4). The even pair wins.
  const a = computeAwards({ playerIds: [1, 2, 3, 4], rounds })
  assert.deepEqual(a.twins, [{ playerIds: [3, 4], aTakenForB: 2, bTakenForA: 2 }])
})

test('twins: a one-sided mix-up is not twins', () => {
  // 1's songs are always taken for 2's, but 2's songs are never taken for 1's
  const a = computeAwards({ playerIds: [1, 2, 3, 4], rounds: [
    { authorId: 1, votes: [v(3, 2), v(4, 2)] },
    { authorId: 2, votes: [v(1, 2), v(3, 2)] }, // guessed right: not a mix-up
  ] })
  assert.deepEqual(a.twins, [])
})

test('twins: a mutual pair is found, and equal pairs share the award', () => {
  const one = computeAwards({ playerIds: [1, 2, 3], rounds: [
    { authorId: 1, votes: [v(3, 2)] }, // 1 taken for 2
    { authorId: 2, votes: [v(3, 1)] }, // 2 taken for 1
  ] })
  assert.deepEqual(one.twins, [{ playerIds: [1, 2], aTakenForB: 1, bTakenForA: 1 }])

  const tie = computeAwards({ playerIds: [1, 2, 3, 4], rounds: [
    { authorId: 1, votes: [v(3, 2)] }, { authorId: 2, votes: [v(3, 1)] }, // pair 1-2
    { authorId: 3, votes: [v(1, 4)] }, { authorId: 4, votes: [v(1, 3)] }, // pair 3-4
  ] })
  assert.deepEqual(tie.twins.map((t) => t.playerIds), [[1, 2], [3, 4]])
})

test('at least you tried: the fewest correct guesses, not given when everybody is equal', () => {
  const rounds = [
    { authorId: 1, votes: [v(2, 1), v(3, 2)] }, // 2 right, 3 wrong
    { authorId: 2, votes: [v(1, 2), v(3, 1)] }, // 1 right, 3 wrong
  ]
  const a = computeAwards({ playerIds: [1, 2, 3], rounds })
  assert.deepEqual(a.atLeastYouTried, [{ playerId: 3, correct: 0, votes: 2 }])

  const equal = computeAwards({ playerIds: [1, 2], rounds: [
    { authorId: 1, votes: [v(2, 1)] },
    { authorId: 2, votes: [v(1, 2)] },
  ] })
  assert.deepEqual(equal.atLeastYouTried, []) // 1 and 1: nobody to tease
  assert.deepEqual(computeAwards({ playerIds: [1, 2, 3], rounds: [] }).atLeastYouTried, [])
})

test('no rounds, or players who left, do not break anything', () => {
  assert.deepEqual(computeAwards({ playerIds: [1, 2, 3], rounds: [] }), { bestGuesser: [], sneakiest: [], twins: [], atLeastYouTried: [] })
  // player 9 left: their votes are ignored
  const a = computeAwards({ playerIds: [1, 2], rounds: [{ authorId: 1, votes: [v(9, 1), v(2, 1)] }] })
  assert.deepEqual(ids(a.bestGuesser), [2])
})

test('an award that everybody would get is not given', () => {
  // 3 players, each guessed 2 songs right and each song was caught twice: nobody stands out
  const rounds = [
    { authorId: 1, votes: [v(2, 1), v(3, 1)] },
    { authorId: 2, votes: [v(1, 2), v(3, 2)] },
    { authorId: 3, votes: [v(1, 3), v(2, 3)] },
  ]
  const a = computeAwards({ playerIds: [1, 2, 3], rounds })
  assert.deepEqual(a.bestGuesser, [])
  assert.deepEqual(a.sneakiest, [])
  assert.deepEqual(a.atLeastYouTried, [])
})
