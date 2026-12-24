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
import { findCard, hearMove, isCardMove, putBack, replayMoves } from './cardMoves'
import { useCardMoveQueue } from './useCardMoveQueue'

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
  // `owed` numbers a silent load that failed and has not been made up.
  const fetchRef = useRef({ seq: 0, applied: 0, boardId: null, loadedId: null, owed: 0 })
  // While a write is in flight the server may or may not hold it yet, so a
  // refetch then would double or drop the optimistic change. Such answers
  // are set aside and fetched again once the writes are done.
  const writesRef = useRef({ active: 0, epoch: 0, stale: false })
  // The newest move heard for each card of one board. A GET answer or a
  // rollback snapshot can be older than a move already shown, so the moves
  // are laid over both; card versions make that safe to repeat.
  const movesRef = useRef({ boardId: null, byCard: new Map() })
  // Our own moves not yet answered.
  const queue = useCardMoveQueue()

  /** Keeps the newest move of each card of one board. */
  const remember = useCallback((boardId, move) => {
    if (movesRef.current.boardId !== String(boardId)) {
      movesRef.current = { boardId: String(boardId), byCard: new Map() }
    }
    const { byCard } = movesRef.current
    if (!(byCard.get(move.cardId)?.version >= move.version)) byCard.set(move.cardId, move)
  }, [])

  const withMoves = useCallback((data) => {
    const moves = movesRef.current
    return moves.boardId === String(data.boardId)
      ? replayMoves(data, moves.byCard.values(), queue.isReplaced)
      : data
  }, [queue])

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
      if (seq > fetches.owed) fetches.owed = 0
      setBoard(sorted)
      setError(null)
      return sorted
    } catch (err) {
      if (!isOutdated()) {
        if (!silent || fetches.loadedId !== boardId) setError(err.message)
        // The board on screen is behind; the next message asks again.
        else fetches.owed = seq
      }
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

  /**
   * Shows a saved move, from a message or from the answer to our own.
   * Returns true when the board has missed something and needs fetching.
   */
  const takeMove = useCallback((boardId, move) => {
    remember(boardId, move)
    const shown = boardRef.current
    if (String(shown?.boardId) !== String(boardId)) return true
    const { board: next, result } = hearMove(shown, move, queue.isReplaced)
    if (next !== shown) setBoard(next)
    return result === 'gap' || result === 'unknown'
  }, [queue, remember, setBoard])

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
      const isOwed = fetchRef.current.owed > 0
      const isMissed = takeMove(boardId, payload)
      if (isMissed || isOwed) loadBoard(boardId, { silent: true })
      onChangeRef.current?.(boardId, payload)
    }

    // subscribeToBoard returns synchronously, so unmounting mid-handshake
    // cannot leave a subscription behind.
    socketUnsubRef.current = subscribeToBoard(boardId, {
      onMessage: receive,
      onResync: refetch,
    })
  }, [loadBoard, takeMove])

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
  targetIndex,
  // The version the card had when the drag began.
  dragVersion
) => {
  // As shown now: the card may have been moved since the drag began.
  const shown = boardRef.current
  const found = findCard(shown, cardId)
  const version = dragVersion ?? found?.card.version

const targetColumn = shown.columns.find(
  c => c.columnId === targetColumnId
)

const filteredCards =
  (targetColumn?.cards || []).filter(c => c.cardId !== cardId)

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

// Left where it is if the card or the column has gone, so it is never lost.
if (found && targetColumn) {
  setBoard(prev => {
    const columns = prev.columns.map(col => ({
      ...col,
      cards: col.cards.filter(c => c.cardId !== cardId)
    }))
    return {
      ...prev,
      columns: columns.map(col => col.columnId === targetColumnId
        ? {
          ...col,
          cards: col.cards.toSpliced(targetIndex, 0, {
            ...found.card,
            columnId: targetColumnId,
            position: newPosition
          })
        }
        : col)
    }
  })
}

const boardId = shown.boardId
const isStillOpen = () => String(fetchRef.current.boardId) === String(boardId)

// REST write: it stays behind JwtFilter and returns a status we can act
// on. The server broadcasts the saved result, which is what reaches the
// other clients — and comes back to us as a move we already hold. No
// refetch here: the optimistic state above already matches. Held as a
// write from the drop, though it may wait for an earlier move of the card.
let isRefused = false
try {
  await queue.move({
    cardId,
    columnId: targetColumnId,
    position: newPosition,
    version,
    card: found && { ...found.card, columnId: found.column.columnId },
  }, {
    write,
    send: (sentVersion) => apiMoveCard(cardId, targetColumnId, newPosition, sentVersion),

    onSaved: (saved) => {
      if (!isStillOpen()) return
      if (isCardMove(saved)) {
        if (takeMove(boardId, saved)) loadBoard(fetchRef.current.boardId, { silent: true })
      } else if (saved?.version != null) {
        // An older server says only the version.
        setBoard(prev => ({
          ...prev,
          columns: prev.columns.map(col => ({
            ...col,
            cards: col.cards.map(c =>
              c.cardId === cardId && !(c.version > saved.version) ? { ...c, version: saved.version } : c
            ),
          })),
        }))
      }
    },

    // On a 409 someone moved this card first. Only this card goes back, to
    // the newest place known for it; the reload shows the rest.
    onRefused: (confirmed) => {
      if (!isStillOpen()) return
      const heard = movesRef.current.byCard.get(cardId)
      const truth = heard?.version > confirmed?.version ? { ...confirmed, ...heard } : confirmed
      if (truth) setBoard(prev => putBack(prev, truth))
      isRefused = true
    },
  })
} catch (err) {
  // Once the refused write is over, so that one reload is enough.
  if (isRefused) loadBoard(fetchRef.current.boardId, { silent: true })
  throw err
}

}, [loadBoard, queue, setBoard, takeMove, write])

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
