import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../api/whiteboardApi'

const EMPTY = { boardId: null, items: [], limit: 0 }

/** `items` with each of `changed` swapped in by id, or appended. */
function merge(items, changed) {
  const byId = new Map(changed.map(item => [item.id, item]))
  const merged = items.map(item => byId.get(item.id) ?? item)
  const known = new Set(items.map(item => item.id))
  return [...merged, ...changed.filter(item => !known.has(item.id))]
}

/**
 * useWhiteboard
 * The whiteboard of one board. It holds no socket of its own: the page
 * passes `refresh` to useBoard's subscription.
 *
 * `available` stays false until a load has worked, so an older server
 * simply has no whiteboard; `settled` says the first answer is in. Every
 * write rejects with the server's error, after which the list is fetched
 * again; a refused push or delete rejects only once it has been.
 */
export function useWhiteboard(boardId) {
  const [data, setData] = useState(EMPTY)
  const [failedId, setFailedId] = useState(null)
  const [pushing, setPushing] = useState(() => new Set())
  // Requests are numbered: an answer is dropped when it is for a board since
  // left, or was asked before something newer that is already shown.
  const ref = useRef({ boardId, seq: 0, applied: 0, pushing: new Set() })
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
      if (!Array.isArray(answer?.items)) throw new Error('No whiteboard')
      state.applied = seq
      setData({ boardId: id, items: answer.items, limit: answer.limit })
    } catch {
      // Whatever is on screen stays; with nothing loaded the panel stays hidden.
      if (!isOutdated()) setFailedId(id)
    }
  }, [])

  useEffect(() => { refresh() }, [boardId, refresh])

  /**
   * Sends one write, folds its answer into the list, then fetches the truth.
   * With `settle`, a refusal is passed on after that fetch, so a message about
   * a task is raised against the task as it now is.
   */
  const write = useCallback(async (send, apply, { settle = false } = {}) => {
    const state = ref.current
    const id = state.boardId
    try {
      const result = await send(id)
      if (state.boardId === id) {
        // Anything asked before now may not include this write.
        state.applied = state.seq
        setData(prev => (prev.boardId === id ? { ...prev, items: apply(prev.items, result) } : prev))
      }
      if (state.boardId === id) refresh()
      return result
    } catch (err) {
      const fetched = state.boardId === id ? refresh() : null
      if (settle) await fetched
      throw err
    }
  }, [refresh])

  const add = useCallback(
    (tasks) => write(id => api.addTasks(id, tasks), (items, result) => merge(items, result.items)),
    [write]
  )

  const update = useCallback(
    (itemId, changes) => write(() => api.updateTask(itemId, changes), (items, saved) => merge(items, [saved])),
    [write]
  )

  const remove = useCallback(
    (itemId) => write(
      () => api.deleteTask(itemId),
      items => items.filter(i => i.id !== itemId),
      { settle: true },
    ),
    [write]
  )

  /** Resolves to null without sending when this task is already being pushed. */
  const push = useCallback(async (itemId) => {
    const inFlight = ref.current.pushing
    if (inFlight.has(itemId)) return null
    inFlight.add(itemId)
    setPushing(new Set(inFlight))
    try {
      return await write(
        () => api.pushTask(itemId),
        (items, result) => merge(items, [result.item]),
        { settle: true },
      )
    } finally {
      inFlight.delete(itemId)
      setPushing(new Set(inFlight))
    }
  }, [write])

  const clearFinished = useCallback(
    () => write(id => api.clearFinishedTasks(id), items => items.filter(i => i.card?.status !== 'DONE')),
    [write]
  )

  const available = data.boardId !== null && data.boardId === boardId

  return {
    items: available ? data.items : EMPTY.items,
    available,
    settled: available || failedId === boardId,
    pushing,
    refresh,
    add,
    update,
    remove,
    push,
    clearFinished,
  }
}
