import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import KanbanColumn from './KanbanColumn'
import CreateColumnModal from './CreateColumnModal'
import CardModal from './CardModal'
import HiddenColumns from './board/HiddenColumns'
import { BoardIcon, PlusIcon } from './shell/icons'
import { kanbanUsage, kanbanWarning, statusOf } from '../api/boardStatus'

/** How long a dropped card keeps its "just landed" settle animation. */
const LANDED_MS = 700

/** A card and the column holding it, or null. */
function findCard(board, cardId) {
  for (const column of board?.columns ?? []) {
    const card = (column.cards ?? []).find(c => c.cardId === cardId)
    if (card) return { card, column }
  }
  return null
}

/**
 * KanbanBoard — the stage.
 *
 * Lays out the columns the page chose to show, with the hidden ones in
 * a panel at the right, and holds the interaction state that spans
 * columns: which card is in flight (so every column opens its gaps) and
 * which card just landed (so it plays its settle animation once).
 *
 * `readOnly` is the view-only mode for people who may read the board but
 * not change it: no dragging, no add or delete for cards and columns.
 */
export default function KanbanBoard({
  board,
  columns = [],
  hiddenColumns = [],
  query = '',
  showDescriptions = true,
  createColumnOpen,
  onCreateColumnOpen,
  onAddColumn,
  onAddCard,
  onDeleteCard,
  onDeleteColumn,
  onHideColumn,
  onShowColumn,
  onChangeColumnType,
  onMoveCard,
  onEditCard,
  onReloadBoard,
  people = [],
  readOnly = false,
}) {
  const [drag, setDrag] = useState(null)
  // The element being dragged, listened to directly: once a live update has
  // taken it off the page, its dragend reaches nothing else.
  const dragSource = useRef(null)
  const [landedCardId, setLandedCardId] = useState(null)
  const landTimer = useRef(null)

  // The card open in the dialog, as it was when opened. The live copy is
  // looked up on every render, so it may move columns while open.
  const [opened, setOpened] = useState(null)
  const openCard = useCallback((cardId) => {
    const found = findCard(board, cardId)
    if (found) setOpened(found)
  }, [board])

  const handleDragStart = useCallback((cardId, columnId) => {
    setDrag({ cardId, columnId })
  }, [])

  // However the drag ends, drag mode ends with it. No pointer is pressed
  // during a drag, so a press also means any earlier one is over.
  useEffect(() => {
    if (!drag) return undefined
    const end = () => setDrag(null)
    const source = dragSource.current
    const events = ['dragend', 'drop', 'pointerdown']
    events.forEach(name => document.addEventListener(name, end))
    source?.addEventListener('dragend', end)
    return () => {
      events.forEach(name => document.removeEventListener(name, end))
      source?.removeEventListener('dragend', end)
    }
  }, [drag])

  const handleDragEnd = useCallback(() => setDrag(null), [])

  /**
   * Wraps the move so the card can be flagged as "just landed" — the
   * flag is cleared on a timer once the settle animation has played.
   */
  const handleMoveCard = useCallback(async (cardId, sourceColumnId, targetColumnId, targetIndex, version) => {
    setDrag(null)
    setLandedCardId(cardId)
    clearTimeout(landTimer.current)
    landTimer.current = setTimeout(() => setLandedCardId(null), LANDED_MS)

    try {
      await onMoveCard?.(cardId, sourceColumnId, targetColumnId, targetIndex, version)
    } catch {
      setLandedCardId(null)
    }
  }, [onMoveCard])

  // Kanban limits count every column on the board, hidden ones included,
  // and every column of an over-limit type carries the warning.
  const usage = useMemo(
    () => (board?.kanbanMode ? kanbanUsage(board.columns, board) : null),
    [board]
  )
  const warningFor = useCallback(
    (col) => kanbanWarning(col, usage, board?.teamSize ?? 0),
    [usage, board]
  )

  const shown = opened && (findCard(board, opened.card.cardId) ?? opened)
  const cardModal = shown && (
    <CardModal
      key={shown.card.cardId}
      card={shown.card}
      columnName={shown.column.name}
      status={statusOf(shown.column)}
      people={people}
      readOnly={readOnly}
      onSubmit={onEditCard}
      onReload={async () => findCard(await onReloadBoard?.(), shown.card.cardId)?.card}
      onClose={() => setOpened(null)}
    />
  )

  const createModal = !readOnly && createColumnOpen && (
    <CreateColumnModal onSubmit={onAddColumn} onClose={() => onCreateColumnOpen(false)} />
  )

  // The dialogs sit at the same place in both layouts, so one being typed in
  // is not remounted when the last column goes or the first one arrives.
  const stage = (board?.columns ?? []).length === 0
    ? (
      <div className="ui-state brd-stage-empty">
        <span className="ui-state-icon"><BoardIcon size={18} /></span>
        <span className="ui-state-title">This board is empty</span>
        <span className="ui-state-desc">
          {readOnly
            ? 'Nothing has been added to it yet.'
            : 'Add your first column to start organising work — “Todo”, “In Progress”, whatever fits.'}
        </span>
        {!readOnly && (
          <button className="ui-btn is-primary" onClick={() => onCreateColumnOpen(true)}>
            <PlusIcon size={12} />
            Create first column
          </button>
        )}
      </div>
    ) : (
    <div className="brd-stage" onDragStartCapture={e => { dragSource.current = e.target }}>
      <div className="brd-columns">
        {columns.length === 0 && (
          <div className="ui-state brd-view-empty">
            <span className="ui-state-title">No columns in this view</span>
            <span className="ui-state-desc">Switch to All cards, or show a hidden column.</span>
          </div>
        )}

        {columns.map((col, idx) => (
          <KanbanColumn
            key={col.columnId}
            column={col}
            columnIndex={idx}
            boardName={board.name}
            query={query}
            drag={drag}
            landedCardId={landedCardId}
            showDescription={showDescriptions}
            onAddCard={onAddCard}
            onDeleteCard={onDeleteCard}
            onDeleteColumn={onDeleteColumn}
            onHideColumn={onHideColumn}
            onChangeColumnType={onChangeColumnType}
            kanbanWarning={warningFor(col)}
            onMoveCard={handleMoveCard}
            readOnly={readOnly}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onOpenCard={onEditCard ? openCard : undefined}
            people={people}
          />
        ))}

        <HiddenColumns
          columns={hiddenColumns}
          onShow={onShowColumn}
          onMoveCard={readOnly ? undefined : handleMoveCard}
          warningFor={warningFor}
        />
      </div>
    </div>
  )

  return (
    <>
      {stage}
      {createModal}
      {cardModal}
    </>
  )
}
