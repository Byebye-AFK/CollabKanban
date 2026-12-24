import { useState, useCallback, useEffect, useRef } from 'react'
import {
  getBoard,
  createColumn,
  createCard,
  moveCard as apiMoveCard,
  deleteCard as apiDeleteCard,
  deleteColumn as apiDeleteColumn,
  setColumnType as apiSetColumnType,
  setKanbanMode as apiSetKanbanMode,
  updateCard as apiUpdateCard,
} from '../api/boardApi'
import {
  subscribeToBoard,
  subscribeToConnection,
} from '../api/socket'
import { applyMove, isCardMove, replayMoves } from './cardMoves'

/**
 * useBoard
 * Central state hook for a single board.
 * Provides optimistic updates for move, delete, add operations
 * so the UI responds instantly without waiting for the server.
 */
export function useBoard() {
  const [board, setBoardState] = useState(null)
  // The board as of the last change, rendered or not: a live message has to be
  // judged against it at once.
  const boardRef = useRef(null)
  const setBoard = useCallback((next) => {
    boardRef.current = typeof next === 'function' ? next(boardRef.current) : next
    setBoardState(boardRef.current)
  }, [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [isLive, setIsLive] = useState(false)

  // ── Board WebSocket ───────────────────────────────────────
  // Receive-only. Writes go over REST; this subscription exists to hear
  // about changes, whoever made them. A card move on /topic/board/{boardId}
  // is applied as it is; any other broadcast triggers a refetch.
  const socketUnsubRef = useRef(null)
  const socketBoardIdRef = useRef(null)

  // Lets the UI say when live updates are off, instead of showing a board
  // that has quietly stopped updating.
  useEffect(() => subscribeToConnection(setIsLive), [])

  // ── Load ──────────────────────────────────────────────────
  // Refetches overlap, and every one of our own writes comes back as a
  // broadcast, so answers are numbered and applied only when still current.
  const fetchRef = useRef({ seq: 0, applied: 0, boardId: null, loadedId: null })
  // While a write is in flight the server may or may not hold it yet, so a
  // refetch then would double or drop the optimistic change. Such answers
  // are set aside and fetched again once the writes are done.
  const writesRef = useRef({ active: 0, epoch: 0, stale: false })
  // The newest move heard for each card of one board. A GET answer or a
  // rollback snapshot can be older than a move already shown, so the moves
  // are laid over both; card versions make that safe to repeat.
  const movesRef = useRef({ boardId: null, byCard: new Map() })

  const withMoves = useCallback((data) => {
    const moves = movesRef.current
    return moves.boardId === String(data.boardId) ? replayMoves(data, moves.byCard.values()) : data
  }, [])

  /**
   * @param {number} boardId
   * @param {{ silent?: boolean }} [options] silent: a background refetch, which
   *   shows no loading state and keeps the board on screen if it fails. Only a
   *   load that is not silent may change which board is current.
   * @returns {Promise<object|undefined>} the board fetched, when it was
   */
  const loadBoard = useCallback(async function load(boardId, { silent = false } = {}) {
    const fetches = fetchRef.current
    const writes = writesRef.current
    // A background reload asked for a board since left is not wanted at all.
    if (silent && fetches.boardId !== null && fetches.boardId !== boardId) return undefined
    fetches.boardId = boardId
    const seq = ++fetches.seq
    const epoch = writes.epoch
    // An answer for a board since left, or older than what is shown.
    const isOutdated = () => fetches.boardId !== boardId || seq < fetches.applied
    if (!silent) {
      setLoading(true)
      setError(null)
    }
    try {
      const data = await getBoard(boardId)
      // Sort columns and cards by position
      const sorted = withMoves({
        ...data,
        columns: [...(data.columns || [])].sort((a, b) => a.position - b.position).map(col => ({
          ...col,
          cards: [...(col.cards || [])].sort((a, b) => a.position - b.position),
        })),
      })
      if (isOutdated()) return sorted
      if (fetches.loadedId === boardId && (writes.active > 0 || writes.epoch !== epoch)) {
        if (writes.active > 0) writes.stale = true
        else load(boardId, { silent: true })
        return sorted
      }
      fetches.applied = seq
      fetches.loadedId = boardId
      setBoard(sorted)
      setError(null)
      return sorted
    } catch (err) {
      if (!isOutdated() && (!silent || fetches.loadedId !== boardId)) setError(err.message)
      return undefined
    } finally {
      if (fetches.boardId === boardId && !silent) setLoading(false)
    }
  }, [setBoard, withMoves])

  /** Runs one write, holding refetches back until it has been answered. */
  const write = useCallback(async (send) => {
    const writes = writesRef.current
    writes.active += 1
    writes.epoch += 1
    try {
      return await send()
    } finally {
      writes.active -= 1
      writes.epoch += 1
      if (writes.active === 0 && writes.stale) {
        writes.stale = false
        loadBoard(fetchRef.current.boardId, { silent: true })
      }
    }
  }, [loadBoard])

  /**
   * Undoes a failed optimistic write, unless the board has since changed.
   * The moves by others heard since are kept; the snapshot may miss other
   * changes, so they are fetched again.
   */
  const restore = useCallback((snapshot) => {
    const id = snapshot.boardId
    if (fetchRef.current.boardId !== id) return
    setBoard(prev => (prev?.boardId === id ? withMoves(snapshot) : prev))
    loadBoard(id, { silent: true })
  }, [loadBoard, setBoard, withMoves])

  // ── Connect Board Socket ─────────────────────────────────
  // Subscribes to live broadcasts for a board. Safe to call repeatedly with
  // the same boardId (no new subscription). `onChange` hears the same
  // messages, so other state on the board needs no subscription of its own;
  // for a card move it is also given the move.
  const onChangeRef = useRef(null)
  const connectBoardSocket = useCallback((boardId, onChange) => {
    onChangeRef.current = onChange ?? null
    if (!boardId || socketBoardIdRef.current === boardId) return

    socketUnsubRef.current?.()
    socketBoardIdRef.current = boardId

    // Apart from a card move, a broadcast only says something changed; the
    // refetch is what makes this client agree with the server. A reconnect
    // means broadcasts were missed outright — the backend's simple broker
    // cannot replay them.
    const refetch = () => {
      loadBoard(boardId, { silent: true })
      onChangeRef.current?.(boardId)
    }

    const receive = (payload) => {
      if (!isCardMove(payload)) {
        refetch()
        return
      }
      if (movesRef.current.boardId !== String(boardId)) {
        movesRef.current = { boardId: String(boardId), byCard: new Map() }
      }
      const { byCard } = movesRef.current
      if (!(byCard.get(payload.cardId)?.version >= payload.version)) byCard.set(payload.cardId, payload)

      const shown = boardRef.current
      const { board: next, result } = String(shown?.boardId) === String(boardId)
        ? applyMove(shown, payload)
        : { result: 'unknown' }
      if (result === 'applied' || result === 'gap') setBoard(next)
      if (result === 'gap' || result === 'unknown') loadBoard(boardId, { silent: true })
      onChangeRef.current?.(boardId, payload)
    }

    // subscribeToBoard returns synchronously, so unmounting mid-handshake
    // cannot leave a subscription behind.
    socketUnsubRef.current = subscribeToBoard(boardId, {
      onMessage: receive,
      onResync: refetch,
    })
  }, [loadBoard, setBoard])

  const disconnectBoardSocket = useCallback(() => {
    socketUnsubRef.current?.()
    socketUnsubRef.current = null
    socketBoardIdRef.current = null
  }, [])

  // ── Add Column ────────────────────────────────────────────
  const addColumn = useCallback(async (boardId, name, type) => {
    // Optimistic: add a placeholder column immediately
    const tempId = `temp-col-${Date.now()}`
    const maxPos = board?.columns?.reduce((m, c) => Math.max(m, c.position), 0) ?? 0
    const placeholder = {
      columnId: tempId,
      name,
      type,
      position: maxPos + 1000,
      cards: [],
      _isOptimistic: true,
    }

    setBoard(prev => ({
      ...prev,
      columns: [...(prev.columns ?? []), placeholder],
    }))

    try {
      const created = await write(() => createColumn({ boardId, name, type, position: placeholder.position }))
      // Replace placeholder with real column from server
      setBoard(prev => ({
        ...prev,
        columns: prev.columns.map(col =>
          col.columnId === tempId ? { ...created, cards: [] } : col
        ),
      }))
    } catch (err) {
      // Revert
      setBoard(prev => ({
        ...prev,
        columns: prev.columns.filter(col => col.columnId !== tempId),
      }))
      throw err
    }
  }, [board, write])

  // ── Add Card ──────────────────────────────────────────────
  const addCard = useCallback(async (payload) => {
    const tempId = `temp-card-${Date.now()}`
    const placeholder = {
      cardId: tempId,
      title: payload.title,
      description: payload.description ?? '',
      position: Date.now(),
      assignedToUserId: payload.assignedToUserId ?? null,
      assignedToName: null,
      _isOptimistic: true,
    }

    // Optimistic: push card into the correct column
    setBoard(prev => ({
      ...prev,
      columns: prev.columns.map(col =>
        col.columnId === payload.columnId
          ? { ...col, cards: [...col.cards, placeholder] }
          : col
      ),
    }))

    try {
      const created = await write(() => createCard(payload))
      // Replace placeholder with real card
      setBoard(prev => ({
        ...prev,
        columns: prev.columns.map(col =>
          col.columnId === payload.columnId
            ? { ...col, cards: col.cards.map(c => c.cardId === tempId ? created : c) }
            : col
        ),
      }))
    } catch (err) {
      // Revert
      setBoard(prev => ({
        ...prev,
        columns: prev.columns.map(col =>
          col.columnId === payload.columnId
            ? { ...col, cards: col.cards.filter(c => c.cardId !== tempId) }
            : col
        ),
      }))
      throw err
    }
  }, [write])

  // ── Move Card ─────────────────────────────────────────────
const moveCard = useCallback(async (
  cardId,
  sourceColumnId,
  targetColumnId,
  targetIndex
) => {
  const snapshot = board

// The version this client last saw, so the server can reject a stale move.
const version = board.columns
  .find(c => c.columnId === sourceColumnId)
  ?.cards.find(c => c.cardId === cardId)
  ?.version

const targetColumn = board.columns.find(
  c => c.columnId === targetColumnId
)


const cards = [...(targetColumn?.cards || [])]

const filteredCards =
  sourceColumnId === targetColumnId
    ? cards.filter(c => c.cardId !== cardId)
    : cards

let newPosition

if (filteredCards.length === 0) {

  newPosition = 1000

} else if (targetIndex === 0) {

  newPosition =
    (filteredCards[0].position || 1000) - 1000

} else if (targetIndex >= filteredCards.length) {

  newPosition =
    (filteredCards[filteredCards.length - 1].position || 0) + 1000

} else {

  const prevPos =
    filteredCards[targetIndex - 1].position

  const nextPos =
    filteredCards[targetIndex].position

  newPosition = Math.floor(
    (prevPos + nextPos) / 2
  )
}

setBoard(prev => {

  let movedCard = null

  const columns = prev.columns.map(col => {

    if (col.columnId === sourceColumnId) {

      movedCard = col.cards.find(
        c => c.cardId === cardId
      )

      return {
        ...col,
        cards: col.cards.filter(
          c => c.cardId !== cardId
        )
      }
    }

    return col
  })

  return {
    ...prev,
    columns: columns.map(col => {

      if (
        col.columnId === targetColumnId &&
        movedCard
      ) {

        const updatedCards = [...col.cards]

        updatedCards.splice(
          targetIndex,
          0,
          {
            ...movedCard,
            columnId: targetColumnId,
            position: newPosition
          }
        )

        return {
          ...col,
          cards: updatedCards
        }
      }

      return col
    })
  }
})

try {

  // REST write: it stays behind JwtFilter and returns a status we can act
  // on. The server broadcasts the saved result, which is what reaches the
  // other clients — and comes back to us as a move we already hold. No
  // refetch here: the optimistic state above already matches.
  const saved = await write(() => apiMoveCard(
    cardId,
    targetColumnId,
    newPosition,
    version
  ))

  // Keep the server's new version, so the next move of this card is not
  // mistaken for a stale one.
  if (saved?.version != null) {
    setBoard(prev => ({
      ...prev,
      columns: prev.columns.map(col => ({
        ...col,
        cards: col.cards.map(c =>
          // A newer move by someone else may have arrived before this answer.
          c.cardId === cardId && !(c.version > saved.version) ? { ...c, version: saved.version } : c
        ),
      })),
    }))
  }

} catch (err) {

  // On a 409 someone moved this card first; the reload shows where it is.
  restore(snapshot)
  throw err

}

}, [board, restore, write])

  // ── Delete Card ───────────────────────────────────────────
  const deleteCard = useCallback(async (cardId, columnId) => {
    const snapshot = board

    // Optimistic: remove card immediately
    setBoard(prev => ({
      ...prev,
      columns: prev.columns.map(col =>
        col.columnId === columnId
          ? { ...col, cards: col.cards.filter(c => c.cardId !== cardId) }
          : col
      ),
    }))

    try {
      await write(() => apiDeleteCard(cardId))
    } catch (err) {
      restore(snapshot)
      throw err
    }
  }, [board, restore, write])

  const deleteColumn = useCallback(async (columnId) => {

    console.log("Delete Column hook called",columnId)
  const snapshot = board

  setBoard(prev => ({
    ...prev,
    columns: prev.columns.filter(
      col => col.columnId !== columnId
    )
  }))

  try {

    await write(() => apiDeleteColumn(columnId))

  } catch (err) {

    restore(snapshot)
    throw err

  }

}, [board, restore, write])

  // ── Edit Card ─────────────────────────────────────────────
  // Not optimistic: the form stays open until the server has answered.
  const editCard = useCallback(async (cardId, changes) => {
    try {
      const saved = await write(() => apiUpdateCard(cardId, changes))
      setBoard(prev => ({
        ...prev,
        columns: prev.columns.map(col => ({
          ...col,
          cards: col.cards.map(c =>
            c.cardId === cardId && !(c.version > saved.version) ? { ...c, ...saved } : c
          ),
        })),
      }))
      return saved
    } catch (err) {
      // 409: someone else saved first; fetch theirs so it can be offered.
      if (err.status === 409) loadBoard(fetchRef.current.boardId, { silent: true })
      throw err
    }
  }, [write, loadBoard])

  // ── Column type ───────────────────────────────────────────
  const changeColumnType = useCallback(async (columnId, type) => {
    const snapshot = board
    setBoard(prev => ({
      ...prev,
      columns: prev.columns.map(col => col.columnId === columnId ? { ...col, type } : col),
    }))
    try {
      await write(() => apiSetColumnType(columnId, type))
    } catch (err) {
      restore(snapshot)
      throw err
    }
  }, [board, restore, write])

  // ── Kanban mode ───────────────────────────────────────────
  const setKanbanMode = useCallback(async (enabled) => {
    const snapshot = board
    setBoard(prev => ({ ...prev, kanbanMode: enabled }))
    try {
      await write(() => apiSetKanbanMode(board.boardId, enabled))
    } catch (err) {
      restore(snapshot)
      throw err
    }
  }, [board, restore, write])

return {
  board,
  loading,
  error,
  isLive,
  loadBoard,
  connectBoardSocket,
  disconnectBoardSocket,
  addColumn,
  addCard,
  moveCard,
  deleteCard,
  deleteColumn,
  editCard,
  changeColumnType,
  setKanbanMode,
}
}
