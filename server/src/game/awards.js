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
//   twins         the pair of players whose songs were confused with each
//                 other the most: a guesser voted for A on B's song, or for B
//                 on A's song. Counts both directions together.
//
//   atLeastYouTried  the fewest correct guesses. Not given when everybody has
//                 the same number (then there is nobody to tease).

export function computeAwards({ playerIds, rounds }) {
  const stats = new Map(playerIds.map((id) => [id, { caught: 0, fooled: 0, correct: 0, cast: 0 }]))
  const confusions = new Map() // "smallerId-biggerId" -> how many times the two were mixed up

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
          const key = [authorId, votedForId].sort((a, b) => a - b).join('-')
          confusions.set(key, (confusions.get(key) ?? 0) + 1)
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
  const mostConfused = Math.max(0, ...confusions.values())
  const twins = mostConfused > 0
    ? [...confusions].filter(([, n]) => n === mostConfused).map(([key, n]) => ({ playerIds: key.split('-').map(Number), times: n }))
    : []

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
