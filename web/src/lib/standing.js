// web/src/lib/standing.js
// The ranking rule, in one place (the server uses the same one when it builds the
// standing; the browser needs it to draw the order "before this round").
//
// Most points first. Equal points: the player who guessed more songs right
// ranks higher. Still equal: the order of joining (just to be stable).

export function byRanking(a, b) {
  return b.points - a.points || b.guessed - a.guessed || a.playerId - b.playerId
}

/** Two players share a rank only when points AND guessed songs are equal. */
export function sameRank(a, b) {
  return a.points === b.points && a.guessed === b.guessed
}
