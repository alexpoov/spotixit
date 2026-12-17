// server/src/game/scoring.js
// The points of ONE round. A pure function: same input -> same output, no
// database, no Express. That makes it easy to test and to read.
//
// Rules (like Dixit):
//   * the guessers are all players except the author of the song
//   * a guess is right if the voter pointed at the author
//   * a player who did not vote counts as a wrong guess and gets 0 points
//
//   some guessed right, but not all of them:
//        author + everyone who guessed right  -> 3 points, the others -> 0
//   everyone guessed right, or nobody did:
//        author -> 0, every guesser who voted -> `allOrNoneBonus` points (default 2)

export const POINTS_HIT = 3
export const DEFAULT_ALL_OR_NONE_BONUS = 2

/**
 * @param {object}   args
 * @param {number}   args.authorId    player who added the song
 * @param {number[]} args.playerIds   everybody in the game, author included
 * @param {{voterId: number, votedForId: number}[]} args.votes  at most one per voter
 * @param {number}   [args.allOrNoneBonus]  points for guessers when all / nobody guessed right
 * @returns {{ points: Object<number, number>, correctIds: number[], outcome: 'mixed'|'all'|'none' }}
 *          `points` has an entry for every player id
 */
export function scoreRound({ authorId, playerIds, votes, allOrNoneBonus = DEFAULT_ALL_OR_NONE_BONUS }) {
  if (!playerIds.includes(authorId)) {
    throw new Error('author is not one of the players')
  }

  // Check the votes first: bad data must fail loudly, not produce wrong points.
  const voteByVoter = new Map()
  for (const { voterId, votedForId } of votes) {
    if (!playerIds.includes(voterId) || !playerIds.includes(votedForId)) {
      throw new Error('vote refers to an unknown player')
    }
    if (voterId === authorId) throw new Error('the author cannot vote on their own song')
    if (voterId === votedForId) throw new Error('a player cannot vote for themselves')
    if (voteByVoter.has(voterId)) throw new Error('a voter has more than one vote')
    voteByVoter.set(voterId, votedForId)
  }

  const guessers = playerIds.filter((id) => id !== authorId)
  const correctIds = guessers.filter((id) => voteByVoter.get(id) === authorId)
  const votedIds = guessers.filter((id) => voteByVoter.has(id))

  const points = Object.fromEntries(playerIds.map((id) => [id, 0]))

  let outcome
  if (correctIds.length === 0) {
    outcome = 'none'
  } else if (correctIds.length === guessers.length) {
    outcome = 'all'
  } else {
    outcome = 'mixed'
  }

  if (outcome === 'mixed') {
    points[authorId] = POINTS_HIT
    for (const id of correctIds) points[id] = POINTS_HIT
  } else {
    // author stays at 0; guessers who actually voted get the consolation points
    for (const id of votedIds) points[id] = allOrNoneBonus
  }

  return { points, correctIds, outcome }
}
