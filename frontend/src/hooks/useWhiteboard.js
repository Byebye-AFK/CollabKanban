import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../api/whiteboardApi'
import * as board from './whiteboardData'

/** How long a layout save may take before it is given up. */
export const LAYOUT_TIMEOUT_MS = 10000
/** How many ids one bulk removal takes. */
const REMOVE_CHUNK = 1000

/** One layout save, which cannot hold up the ones behind it for ever. */
function sendLayout(boardId, layout) {
  const abort = new AbortController()
  let timer
  const tooLong = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Saving the new place took too long. Check your connection and try again.'))
      abort.abort()
    }, LAYOUT_TIMEOUT_MS)
  })
  return Promise.race([api.saveLayout(boardId, layout, abort.signal), tooLong])
    .finally(() => clearTimeout(timer))
}

/**
 * useWhiteboard
 * The whiteboard of one board: tasks, shapes and arrows. It holds no socket
 * of its own: the page passes `refresh` and `refreshForCard` to useBoard's
 * subscription.
 *
 * `available` stays false until a load with shapes has worked, so an older
 * server simply has no canvas; `supported` says it has a whiteboard at all,
 * and `settled` that the first answer is in. Every write rejects with the
 * server's error, after which everything is fetched again; a refused push
 * or delete rejects only once it has been.
 *
 * Moves show at once. Until the server has one, it is laid over whatever a
 * refetch brings, and a refused one is simply lifted off again.
 */
export function useWhiteboard(boardId) {
  const [data, setData] = useState(board.EMPTY)
  const [answered, setAnswered] = useState({ supported: null, failed: null })
  const [moves, setMoves] = useState(() => new Map())
  const [pushing, setPushing] = useState(() => new Set())
  // Requests are numbered: an answer is dropped when it is for a board since
  // left, or was asked before something newer that is already shown.
  const ref = useRef({ boardId, seq: 0, applied: 0, pushing: new Set(), token: 0, sends: null })
  ref.current.boardId = boardId

  const refresh = useCallback(async () => {
    const state = ref.current
    const id = state.boardId
    if (!id) return
    const seq = ++state.seq
    const isOutdated = () => state.boardId !== id || seq <= state.applied
    try {
      const answer = await api.getWhiteboard(id)
      if (isOutdated()) return
      if (Array.isArray(answer?.items)) setAnswered(prev => ({ ...prev, supported: id }))
      const next = board.read(id, answer)
      if (!next) throw new Error('No canvas')
      state.applied = seq
      state.cards = { boardId: id, ids: new Set(next.items.map(i => i.card?.cardId)) }
      setData(next)
    } catch {
      // Whatever is on screen stays; with nothing loaded the canvas stays hidden.
      if (!isOutdated()) setAnswered(prev => ({ ...prev, failed: id }))
    }
  }, [])

  useEffect(() => { refresh() }, [boardId, refresh])

  /**
   * A card was moved: refetches only if its task could be showing the old
   * column, that is, the card is on the whiteboard or that cannot be told yet.
   */
  const refreshForCard = useCallback((cardId) => {
    const state = ref.current
    const isCurrent = state.cards?.boardId === state.boardId && state.seq === state.applied
    if (isCurrent && !state.cards.ids.has(cardId)) return undefined
    return refresh()
  }, [refresh])

  /** Anything asked before now may not include a write just answered. */
  const settleWrite = useCallback((id, apply) => {
    const state = ref.current
    if (state.boardId !== id) return
    state.applied = state.seq
    setData(prev => (prev.boardId === id ? apply(prev) : prev))
  }, [])

  /**
   * Sends one write, folds its answer in, then fetches the truth. With
   * `settle`, a refusal is passed on after that fetch, so a message about a
   * task is raised against the task as it now is.
   */
  const write = useCallback(async (send, apply, { settle = false, refetch = true } = {}) => {
    const state = ref.current
    const id = state.boardId
    try {
      const result = await send(id)
      settleWrite(id, prev => apply(prev, result))
      if (refetch && state.boardId === id) refresh()
      return result
    } catch (err) {
      const fetched = state.boardId === id ? refresh() : null
      if (settle) await fetched
      throw err
    }
  }, [refresh, settleWrite])

  /** Saves new places and sizes. Sends go one at a time, so the last one wins. */
  const move = useCallback(async (layout) => {
    const state = ref.current
    const id = state.boardId
    const clean = board.cleanLayout(layout)
    if (clean.items.length + clean.shapes.length === 0) return
    const token = ++state.token
    setMoves(prev => board.addMoves(prev, clean, id, token))
    const send = () => sendLayout(id, clean)
    const sent = state.sends ? state.sends.then(send, send) : send()
    state.sends = sent
    try {
      await sent
      settleWrite(id, prev => board.applyLayout(prev, clean))
      if (state.boardId === id) refresh()
    } catch (err) {
      if (state.boardId === id) refresh()
      throw err
    } finally {
      if (state.sends === sent) state.sends = null
      setMoves(prev => board.dropMoves(prev, token))
    }
  }, [refresh, settleWrite])

  const writes = useMemo(() => ({
    add: tasks => write(id => api.addTasks(id, tasks), (d, r) => board.upsert(d, 'items', r.items)),
    addCards: cards => write(id => api.addCards(id, cards), (d, r) => board.upsert(d, 'items', r.items)),
    update: (itemId, changes) => write(
      () => api.updateTask(itemId, changes), (d, saved) => board.upsert(d, 'items', [saved]),
    ),
    remove: itemId => write(
      () => api.deleteTask(itemId), d => board.without(d, 'items', [itemId]), { settle: true },
    ),
    clearFinished: () => write(id => api.clearFinishedTasks(id), board.withoutFinished),
    addShapes: shapes => write(id => api.createShapes(id, shapes), (d, r) => board.upsert(d, 'shapes', r.shapes)),
    // `refetch: false` when more writes follow; the caller refreshes after the last.
    updateShape: (shapeId, changes, options) => write(
      () => api.updateShape(shapeId, changes), (d, saved) => board.upsert(d, 'shapes', [saved]), options,
    ),
    // A refusal carries what had already gone, as `removed`.
    removeMany: lists => write(async id => {
      const removed = { items: [], shapes: [], arrows: [] }
      for (const chunk of board.chunks(lists, REMOVE_CHUNK)) {
        try {
          await api.removeFromWhiteboard(id, chunk)
        } catch (err) {
          throw Object.assign(err, { removed })
        }
        settleWrite(id, prev => board.withoutAll(prev, chunk))
        for (const list of Object.keys(removed)) removed[list].push(...chunk[list])
      }
    }, d => d),
    removeShape: shapeId => write(() => api.deleteShape(shapeId), d => board.without(d, 'shapes', [shapeId])),
    addArrows: arrows => write(id => api.createArrows(id, arrows), (d, r) => board.upsert(d, 'arrows', r.arrows)),
    removeArrow: arrowId => write(() => api.deleteArrow(arrowId), d => board.without(d, 'arrows', [arrowId])),
  }), [write, settleWrite])

  /** Resolves to null without sending when this task is already being pushed. */
  const push = useCallback(async (itemId) => {
    const inFlight = ref.current.pushing
    if (inFlight.has(itemId)) return null
    inFlight.add(itemId)
    setPushing(new Set(inFlight))
    try {
      return await write(
        () => api.pushTask(itemId),
        (d, result) => board.upsert(d, 'items', [result.item]),
        { settle: true },
      )
    } finally {
      inFlight.delete(itemId)
      setPushing(new Set(inFlight))
    }
  }, [write])

  const available = data.boardId !== null && data.boardId === boardId
  const shown = useMemo(
    () => board.withMoves(available ? data : board.EMPTY, moves, boardId),
    [available, data, moves, boardId],
  )

  return {
    items: shown.items,
    shapes: shown.shapes,
    arrows: shown.arrows,
    limit: shown.limit,
    shapeLimit: shown.shapeLimit,
    arrowLimit: shown.arrowLimit,
    available,
    supported: available || answered.supported === boardId,
    settled: available || answered.failed === boardId,
    pushing,
    refresh,
    refreshForCard,
    move,
    push,
    ...writes,
  }
}
