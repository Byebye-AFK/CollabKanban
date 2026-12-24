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

function insert(cards, card) {
  const at = cards.findIndex(c => sortsAfter(c, card))
  return cards.toSpliced(at === -1 ? cards.length : at, 0, card)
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
  const known = findCard(board, move.cardId)?.card
  if (known?.version == null) return { board, result: 'unknown' }
  if (move.version <= known.version) return { board, result: 'old' }
  if (!board.columns.some(c => c.columnId === move.columnId)) return { board, result: 'unknown' }

  const moved = { ...known, ...move }
  const columns = board.columns.map(column => {
    const cards = column.cards.filter(c => c.cardId !== move.cardId)
    if (column.columnId !== move.columnId) {
      return cards.length === column.cards.length ? column : { ...column, cards }
    }
    return { ...column, cards: insert(cards, moved) }
  })
  return { board: { ...board, columns }, result: move.version === known.version + 1 ? 'applied' : 'gap' }
}

/** The card and the column holding it, or null. */
export function findCard(board, cardId) {
  for (const column of board.columns) {
    const card = column.cards.find(c => c.cardId === cardId)
    if (card) return { card, column }
  }
  return null
}

/** `board` with the card raised to `version`, staying where it is. */
function raiseVersion(board, cardId, version) {
  return {
    ...board,
    columns: board.columns.map(column => ({
      ...column,
      cards: column.cards.map(c => (c.cardId === cardId && c.version < version ? { ...c, version } : c)),
    })),
  }
}

/**
 * applyMove, except for a move of ours that a later drop has replaced: it
 * only brings its version, so the card stays where it was last dropped, and
 * `result` is 'held'.
 */
export function hearMove(board, move, isReplaced) {
  if (!isReplaced(move)) return applyMove(board, move)
  return { board: raiseVersion(board, move.cardId, move.version), result: 'held' }
}

/** `board` with every move it is older than, for an answer or a snapshot taken before them. */
export function replayMoves(board, moves, isReplaced = () => false) {
  let next = board
  for (const move of moves) next = hearMove(next, move, isReplaced).board
  return next
}

/**
 * Puts `card` in its column by position, replacing what is shown of it. The
 * board is returned as it was if that column has gone, if the card is shown
 * at a higher version, or if it is not shown and `isRemoved` is not set.
 */
export function putBack(board, card, { isRemoved = false } = {}) {
  const shown = findCard(board, card.cardId)?.card
  if (shown ? shown.version > card.version : !isRemoved) return board
  if (!board.columns.some(c => c.columnId === card.columnId)) return board
  return {
    ...board,
    columns: board.columns.map(column => {
      const cards = column.cards.filter(c => c.cardId !== card.cardId)
      if (column.columnId !== card.columnId) return { ...column, cards }
      return { ...column, cards: insert(cards, card) }
    }),
  }
}
