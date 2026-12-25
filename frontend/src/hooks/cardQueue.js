/**
 * Our own writes to cards. Writes to one card are sent one at a time, each
 * with the version the one before it produced. When a move is refused, what
 * waits behind it is never sent.
 *
 * There is one queue for the whole app, not one per board view: leaving a
 * board does not make its unanswered moves any less pending.
 */

/** cardId to the writes to that card that new ones must wait behind. */
const lines = new Map()
/** Every line with a write unfinished, including ones given up on. */
const active = new Set()
// Which version each of our writes made from which: `cardId@from` to `to`.
const made = new Map()
const own = new Set()

const warn = (event) => {
  event.preventDefault()
  event.returnValue = ''
}
let isWarning = false

/** The browser asks before closing only while a move is unanswered. */
function updateWarning() {
  const isPending = [...active].some(line => line.drops > 0)
  if (isPending === isWarning) return
  isWarning = isPending
  window[isPending ? 'addEventListener' : 'removeEventListener']('beforeunload', warn)
}

const latest = (cardId, version) => {
  let at = version
  while (made.has(`${cardId}@${at}`)) at = made.get(`${cardId}@${at}`)
  return at
}

/** Records what one of our writes did, from the version it was sent with. */
function record(line, cardId, from, saved, place) {
  if (saved?.version == null) return
  if (from != null && saved.version !== from) made.set(`${cardId}@${from}`, saved.version)
  own.add(`${cardId}@${saved.version}`)
  line.confirmed = { ...line.confirmed, ...place, ...saved }
}

/**
 * The line a new write joins. `owner` is who is signed in: nobody waits
 * behind another person's writes.
 */
function join({ cardId, boardId, owner, card }) {
  let line = lines.get(cardId)
  if (!line || line.owner !== owner) {
    line = { cardId, boardId, owner, size: 0, drops: 0, tail: null, sent: null, confirmed: card, refusal: null }
    lines.set(cardId, line)
  }
  line.size += 1
  active.add(line)
  return line
}

/** Runs `body` when the line reaches it; at once if nothing is ahead. */
function perform(line, cardId, body) {
  const turn = async () => {
    try {
      if (line.refusal) throw line.refusal
      return await body()
    } finally {
      line.size -= 1
      if (line.size === 0) {
        active.delete(line)
        if (lines.get(cardId) === line) lines.delete(cardId)
      }
      updateWarning()
    }
  }
  const run = line.tail ? line.tail.then(turn) : turn()
  line.tail = run.catch(() => {})
  return run
}

/**
 * True for a write of ours that a later drop, still unanswered, replaces.
 * Before its answer arrives, our move is known by what was sent.
 */
function isReplaced(move) {
  const line = lines.get(move.cardId)
  if (!line || line.drops === 0) return false
  if (own.has(`${move.cardId}@${move.version}`)) return true
  const { sent } = line
  return line.drops > 1 && sent !== null && move.version === sent.version + 1
    && move.columnId === sent.columnId && move.position === sent.position
}

/** True while a drop of this card has not been answered. */
const isMoving = cardId => (lines.get(cardId)?.drops ?? 0) > 0

/**
 * @param {object} drop `cardId`, `boardId`, `owner`, `columnId`, `position`,
 *   the `version` seen when the drag began, and `card` as it was before this
 *   drop
 * @param {object} handlers `write` wraps the whole wait; `send(version)` is
 *   the request; `onSaved(answer)` runs for each answer; `onRefused(card)`
 *   runs once, with the card as last confirmed by the server
 */
async function move(drop, { write, send, onSaved, onRefused }) {
  const { cardId, columnId, position } = drop
  const line = join(drop)
  line.drops += 1
  updateWarning()

  await write(() => perform(line, cardId, async () => {
    const version = drop.version == null ? drop.version : latest(cardId, drop.version)
    line.sent = { columnId, position, version }
    try {
      const saved = await send(version)
      line.sent = null
      line.drops -= 1
      record(line, cardId, version, saved, { columnId, position })
      onSaved(saved)
    } catch (err) {
      line.refusal = err
      line.drops = 0
      if (lines.get(cardId) === line) lines.delete(cardId)
      onRefused(line.confirmed)
      throw err
    }
  }))
}

/**
 * An edit. It waits for the card's earlier writes; its own failure is the
 * caller's to handle and holds nothing else back.
 * `send(version)` gets the form's version, carried forward only through our
 * own writes, so a change by someone else still conflicts.
 */
function edit(target, version, send) {
  const line = join(target)
  return perform(line, target.cardId, async () => {
    const from = version == null ? version : latest(target.cardId, version)
    const saved = await send(from)
    record(line, target.cardId, from, saved)
    return saved
  })
}

/**
 * A delete. If a move ahead of it is refused it is not sent, and `onFailed`
 * gets the card as last confirmed.
 */
function remove(target, send, onFailed) {
  const line = join(target)
  return perform(line, target.cardId, async () => send()).catch((err) => {
    onFailed(line.confirmed)
    throw err
  })
}

/**
 * Null when this board has no move unanswered; otherwise resolves, once all
 * of them are settled, to the failed ones: `cardId`, the card as last
 * confirmed, and `isUnknown` when the server never answered, so that it may
 * still make the move.
 */
function movesSettled(boardId) {
  const waiting = [...active].filter(line => line.drops > 0 && String(line.boardId) === String(boardId))
  if (waiting.length === 0) return null
  return Promise.all(waiting.map(line => line.tail))
    .then(() => waiting.filter(line => line.refusal)
      .map(({ cardId, confirmed, refusal }) => ({ cardId, confirmed, isUnknown: refusal.status == null })))
}

/** For tests, where one test's unanswered writes must not reach the next. */
export function resetCardQueue() {
  lines.clear()
  active.clear()
  made.clear()
  own.clear()
  updateWarning()
}

export const cardQueue = { move, edit, remove, movesSettled, isReplaced, isMoving }
