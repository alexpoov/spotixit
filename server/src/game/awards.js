// server/src/game/awards.js
// The awards at the end of the game. Pure maths over the votes, no database
// inside computeAwards (loadAwards below is the small part that reads it).
//
// A "vote" in a round is { voterId, votedForId }; the round knows its authorId.
// Words used below:
//   caught  = how many times somebody guessed MY song correctly
//   fooled  = how many times somebody voted for another person on MY song
//   correct = how many correct guesses I made on other people's songs
//
// The four awards (ties are shared unless a tie-break says otherwise):
//
//   bestGuesser   the most correct guesses.
//
// An award is not given when EVERYBODY would get it (all players tied): it
// would not tell anything.
//
//   sneakiest     the fewest `caught`, but at least 1: a song nobody ever
//                 recognised is not sneaky, it is just unrecognisable (the goal
//                 of the game is to be guessed by SOMEBODY, but not by everyone).
//                 TIE-BREAK: the one who `fooled` more people wins (more people
//                 tried and failed); if still equal, they share the award.
//
//   twins         a pair (A, B) whose songs were mistaken for EACH OTHER's:
//                 on A's songs other players voted for B, AND on B's songs
//                 other players voted for A. Both directions are required
//                 ("and vice versa"), so a one-sided mix-up is not twins.
//                 RANKING: the weaker direction counts first (the true twins
//                 are mixed up equally often both ways), then the total.
//                 Pairs with the same numbers all get the award.
//
//   atLeastYouTried  the fewest correct guesses. Not given when everybody has
//                 the same number (then there is nobody to tease).

export function computeAwards({ playerIds, rounds }) {
  const stats = new Map(playerIds.map((id) => [id, { caught: 0, fooled: 0, correct: 0, cast: 0 }]))
  const mistaken = new Map() // "authorId>votedForId" -> how many times the author's song was taken for votedFor's

  for (const { authorId, votes } of rounds) {
    for (const { voterId, votedForId } of votes) {
      const voter = stats.get(voterId)
      const author = stats.get(authorId)
      if (!voter || !author) continue // somebody left the game meanwhile
      voter.cast++
      if (votedForId === authorId) {
        voter.correct++
        author.caught++
      } else {
        author.fooled++
        if (stats.has(votedForId)) {
          const key = `${authorId}>${votedForId}`
          mistaken.set(key, (mistaken.get(key) ?? 0) + 1)
        }
      }
    }
  }

  const rows = playerIds.map((id) => ({ playerId: id, ...stats.get(id) }))

  // ---- best guesser ----
  const mostCorrect = Math.max(0, ...rows.map((r) => r.correct))
  const bestGuesser = mostCorrect > 0
    ? rows.filter((r) => r.correct === mostCorrect).map((r) => ({ playerId: r.playerId, correct: r.correct, votes: r.cast }))
    : []
  const bestGuesserShown = bestGuesser.length < rows.length ? bestGuesser : []

  // ---- sneakiest one ----
  const candidates = rows.filter((r) => r.caught >= 1)
  let sneakiest = []
  if (candidates.length > 0) {
    const fewestCaught = Math.min(...candidates.map((r) => r.caught))
    const lowest = candidates.filter((r) => r.caught === fewestCaught)
    const mostFooled = Math.max(...lowest.map((r) => r.fooled))
    sneakiest = lowest
      .filter((r) => r.fooled === mostFooled)
      .map((r) => ({ playerId: r.playerId, caught: r.caught, fooled: r.fooled }))
  }
  if (sneakiest.length === rows.length) sneakiest = []

  // ---- twins ----
  const pairs = []
  for (let i = 0; i < playerIds.length; i++) {
    for (let j = i + 1; j < playerIds.length; j++) {
      const [a, b] = [playerIds[i], playerIds[j]]
      const aTakenForB = mistaken.get(`${a}>${b}`) ?? 0 // A's songs, voted as B's
      const bTakenForA = mistaken.get(`${b}>${a}`) ?? 0 // B's songs, voted as A's
      if (aTakenForB >= 1 && bTakenForA >= 1) {
        pairs.push({ playerIds: [a, b], aTakenForB, bTakenForA, weaker: Math.min(aTakenForB, bTakenForA), total: aTakenForB + bTakenForA })
      }
    }
  }
  const bestWeaker = Math.max(0, ...pairs.map((p) => p.weaker))
  const bestTotal = Math.max(0, ...pairs.filter((p) => p.weaker === bestWeaker).map((p) => p.total))
  const twins = pairs
    .filter((p) => p.weaker === bestWeaker && p.total === bestTotal)
    .map(({ playerIds: ids, aTakenForB, bTakenForA }) => ({ playerIds: ids, aTakenForB, bTakenForA }))

  // ---- at least you tried ----
  const fewestCorrect = Math.min(...rows.map((r) => r.correct))
  const atLeastYouTried = rows.length > 0 && fewestCorrect < mostCorrect
    ? rows.filter((r) => r.correct === fewestCorrect).map((r) => ({ playerId: r.playerId, correct: r.correct, votes: r.cast }))
    : []

  return { bestGuesser: bestGuesserShown, sneakiest, twins, atLeastYouTried }
}

/** Reads the closed rounds of a room and computes its awards. */
export function loadAwards(db, roomId) {
  const playerIds = db.prepare('SELECT id FROM players WHERE room_id = ? ORDER BY id').all(roomId).map((p) => p.id)
  const rounds = db.prepare(`
    SELECT r.id, s.player_id AS authorId
    FROM rounds r JOIN songs s ON s.id = r.song_id
    WHERE r.room_id = ? AND r.closed = 1 ORDER BY r.number`).all(roomId)
  const votesOf = db.prepare('SELECT voter_id AS voterId, voted_for_id AS votedForId FROM votes WHERE round_id = ?')
  return computeAwards({
    playerIds,
    rounds: rounds.map((r) => ({ authorId: r.authorId, votes: votesOf.all(r.id) })),
  })
}
