import { useState } from 'react'

/**
 * Our own card moves. Moves of one card are sent one at a time, each with the
 * version the one before it produced; when one is refused, those waiting
 * behind it are never sent.
 */
function createQueue() {
  /** cardId to the moves of that card not yet answered. */
  const lines = new Map()
  // Which version each of our moves made from which: `cardId@from` to `to`.
  const made = new Map()
  const own = new Set()

  const latest = (cardId, version) => {
    let at = version
    while (made.has(`${cardId}@${at}`)) at = made.get(`${cardId}@${at}`)
    return at
  }

  /**
   * True for a move of ours that a later drop, still unanswered, replaces.
   * Before its answer arrives, our move is known by what was sent.
   */
  const isReplaced = (move) => {
    const line = lines.get(move.cardId)
    if (!line) return false
    if (own.has(`${move.cardId}@${move.version}`)) return true
    const { sent } = line
    return line.waiting > 1 && sent !== null && move.version === sent.version + 1
      && move.columnId === sent.columnId && move.position === sent.position
  }

  /**
   * @param {object} drop `cardId`, `columnId`, `position`, the `version` seen
   *   when the drag began, and `card` as it was before this drop
   * @param {object} handlers `write` wraps the whole wait; `send(version)` is
   *   the request; `onSaved(answer)` runs for each answer; `onRefused(card)`
   *   runs once, with the card as last confirmed by the server
   */
  const move = async (drop, { write, send, onSaved, onRefused }) => {
    const { cardId, columnId, position } = drop
    let line = lines.get(cardId)
    if (!line) {
      line = { waiting: 0, tail: null, sent: null, confirmed: drop.card, refusal: null }
      lines.set(cardId, line)
    }
    line.waiting += 1

    const turn = async () => {
      if (line.refusal) throw line.refusal
      const version = drop.version == null ? drop.version : latest(cardId, drop.version)
      line.sent = { columnId, position, version }
      try {
        const saved = await send(version)
        line.waiting -= 1
        if (saved?.version != null) {
          if (version != null && saved.version !== version) made.set(`${cardId}@${version}`, saved.version)
          own.add(`${cardId}@${saved.version}`)
          line.confirmed = { ...line.confirmed, columnId, position, ...saved }
        }
        if (line.waiting === 0) lines.delete(cardId)
        onSaved(saved)
      } catch (err) {
        line.refusal = err
        lines.delete(cardId)
        onRefused(line.confirmed)
        throw err
      }
    }

    await write(() => {
      const run = line.tail ? line.tail.then(turn) : turn()
      line.tail = run.catch(() => {})
      return run
    })
  }

  return { move, isReplaced }
}

export function useCardMoveQueue() {
  const [queue] = useState(createQueue)
  return queue
}
