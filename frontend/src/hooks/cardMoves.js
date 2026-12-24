/**
 * A card move as another person hears it: the card as the server saved it,
 * which is the same shape the board GET lists it in. All pure.
 */

/** True when a live message holds enough to redraw the moved card. */
export function isCardMove(payload) {
  return Number.isInteger(payload?.cardId)
    && Number.isInteger(payload.columnId)
    && Number.isInteger(payload.version)
    && Number.isFinite(payload.position)
}

/** The server's order within a column: position (none last), then id. */
function sortsAfter(a, b) {
  const first = a.position ?? Infinity
  const second = b.position ?? Infinity
  return first === second ? a.cardId > b.cardId : first > second
}

/**
 * Puts the moved card where the message says, if the message is newer than
 * what the board holds.
 *
 * `result` is 'applied' for the next version, 'gap' when versions were skipped
 * (applied, but something else was missed), 'old' for a version already held,
 * and 'unknown' when the card, its version or the column is not on the board.
 * The board is returned as it was for the last two.
 */
export function applyMove(board, move) {
  const known = board.columns.flatMap(c => c.cards).find(c => c.cardId === move.cardId)
  if (known?.version == null) return { board, result: 'unknown' }
  if (move.version <= known.version) return { board, result: 'old' }
  if (!board.columns.some(c => c.columnId === move.columnId)) return { board, result: 'unknown' }

  const moved = { ...known, ...move }
  const columns = board.columns.map(column => {
    const cards = column.cards.filter(c => c.cardId !== move.cardId)
    if (column.columnId !== move.columnId) {
      return cards.length === column.cards.length ? column : { ...column, cards }
    }
    const at = cards.findIndex(c => sortsAfter(c, moved))
    cards.splice(at === -1 ? cards.length : at, 0, moved)
    return { ...column, cards }
  })
  return { board: { ...board, columns }, result: move.version === known.version + 1 ? 'applied' : 'gap' }
}

/** `board` with every move it is older than, for an answer or a snapshot taken before them. */
export function replayMoves(board, moves) {
  let next = board
  for (const move of moves) next = applyMove(next, move).board
  return next
}
